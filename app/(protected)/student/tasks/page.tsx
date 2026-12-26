import { studentTaskHref } from "@/services/student-experience/task-scope";
import { ActivityClassroomField } from "@/components/dashboard/student-activity-filters";
import { TaskEntryCard } from "@/components/dashboard/task-entry-card";
import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { StudentAnalysisReturnLink } from "@/components/dashboard/student-analysis-return-link";
import { ExamAttemptBadge } from "@/components/exams/exam-attempt-badge";
import Link from "next/link";
import { Role } from "@prisma/client";
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  ClipboardList,
  Sparkles,
} from "lucide-react";
import { EmptyState } from "@/components/dashboard/empty-state";
import { StudentPageHeader } from "@/components/dashboard/student-page-header";
import {
  StudentTaskList,
  STUDENT_TASK_PRESENTATION,
} from "@/components/dashboard/student-task-list";
import {
  StudentActivityFilters,
  StudentActivityPagination,
} from "@/components/dashboard/student-activity-list";
import { SurveyAvailabilityRefresh } from "@/components/course-surveys/survey-availability-refresh";
import { requirePageRole } from "@/services/auth/page-authorization";
import { listStudentTaskClassrooms } from "@/services/courses/student-access";
import {
  studentTaskContext,
  studentTaskDate,
} from "@/services/dashboard/student-task-overview";
import {
  activityHref,
  withAssignmentTaskReturn,
} from "@/services/student-experience/activity-query";
import {
  readActivityPage,
  readActivityPageQuery,
} from "@/services/student-experience/activity-page";
import {
  getTaskRecordCounts,
  loadActivityTasks,
} from "@/services/student-experience/activity-service";
import { loadStudentTaskInsights } from "@/services/student-experience/task-insights";

const entries = [
  { kind: "attendance", view: "attendance" },
  { kind: "assignment", view: "assignments" },
  { kind: "exam", view: "exams" },
  { kind: "survey", view: "surveys" },
] as const;

const FEED_DOT_CLASS = {
  exam: "bg-violet-600",
  assignment: "bg-blue-600",
  attendance: "bg-emerald-600",
} as const;

const FEED_BADGE_CLASS = {
  violet: "text-violet-700",
  emerald: "text-emerald-700",
  amber: "text-amber-700",
  sky: "text-sky-700",
} as const;

export default async function StudentTasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const student = await requirePageRole(Role.STUDENT);
  const raw = await searchParams;
  const query = readActivityPageQuery("tasks", raw);
  const [overview, classrooms, insights] = await Promise.all([
    readActivityPage(() => loadActivityTasks(student.id, query)),
    listStudentTaskClassrooms(student.id, query.courseId),
    loadStudentTaskInsights(student.id, {
      courseId: query.courseId,
      classroomId: query.classroomId,
    }),
  ]);
  const completed = await getTaskRecordCounts(
    student.id,
    query,
    overview.counts,
  );
  const returnTo = activityHref("tasks", {
    ...query,
    page: overview.pagination.page,
  });
  const pending = overview.items
    .filter((item) => item.status === "TODO")
    .map((item) =>
      item.kind === "assignment"
        ? { ...item, href: withAssignmentTaskReturn(item.href, returnTo) }
        : item,
    );
  const upcoming = overview.items.filter((item) => item.status === "UPCOMING");

  return (
    <section className="space-y-4">
      <SurveyAvailabilityRefresh at={overview.nextChangeAt?.toISOString()} />
      <StudentPageHeader
        actions={
          <>
            <div className="w-[min(20rem,78vw)]">
              <ActivityClassroomField
                formId="student-task-filters"
                query={query}
                classrooms={classrooms.filter(
                  (room) => room.courseName !== null,
                )}
              />
            </div>
            {query.analysisReturn ? (
              <StudentAnalysisReturnLink href={query.analysisReturn} />
            ) : (
              <StudentHomeBack returnTo={raw.returnTo} />
            )}
          </>
        }
        title="学习任务"
        description="查看各类学习记录，按截止时间处理待办。"
      />

      {/* 顶部四联固定高入口卡（方案 B） */}
      <section aria-label="学习任务分类">
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {entries.map(({ kind, view }) => {
            const { label } = STUDENT_TASK_PRESENTATION[kind];
            return (
              <li key={kind} id={kind} className="scroll-mt-24">
                <TaskEntryCard
                  variant="compact"
                  kind={kind}
                  label={label}
                  completed={completed[kind]}
                  count={overview.counts[kind]}
                  href={withAssignmentTaskReturn(
                    activityHref(view, {
                      courseId: query.courseId,
                      classroomId: query.classroomId,
                    }),
                    kind === "assignment" ? returnTo : undefined,
                  )}
                />
              </li>
            );
          })}
        </ul>
      </section>

      {/* 下方严格等高固定高度双栏（桌面端锁定 468px，内部平滑滚动） */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* 左栏：我的待办 */}
        <section
          className="relative flex min-h-0 flex-col rounded-[14px] border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:h-[468px]"
          aria-labelledby="student-pending-tasks"
        >
          <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2">
            <h2
              id="student-pending-tasks"
              className="inline-flex items-center gap-2 text-[15px] font-bold text-slate-900"
            >
              我的待办 <span className="st-count">{overview.pendingTotal}</span>
            </h2>
          </div>

          <div className="mb-3 shrink-0">
            <StudentActivityFilters
              view="tasks"
              query={query}
              classrooms={[]}
              total={overview.pagination.total}
            />
          </div>

          <div className="min-h-0 flex-1 [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent] overflow-y-auto pr-1">
            {!overview.items.length ? (
              <div className="flex h-full min-h-[140px] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4">
                <EmptyState
                  compact
                  icon={ClipboardList}
                  title={
                    query.status === "ALL" && query.kind === "ALL"
                      ? "暂无待办"
                      : "暂无符合条件的任务"
                  }
                  description="可以调整筛选，或查看各类任务记录。"
                />
              </div>
            ) : (
              <>
                {pending.length > 0 ? (
                  <StudentTaskList
                    items={pending}
                    priorityId={
                      overview.pagination.page === 1
                        ? pending[0]?.id
                        : undefined
                    }
                    layout="workspace"
                  />
                ) : null}
                {pending.length > 0 && pending.length <= 2 ? (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs text-slate-500">
                    <Sparkles
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-sky-600"
                    />
                    <span>
                      其余学习任务均已按时处理，可在右侧复盘最新出分或进入错题本巩固。
                    </span>
                  </div>
                ) : null}
                <StudentActivityPagination
                  view="tasks"
                  query={query}
                  pagination={overview.pagination}
                />
              </>
            )}
          </div>

          {/* 底部固定贴齐：即将开始 / 提前关注 */}
          <div className="mt-3 shrink-0 border-t border-dashed border-slate-200 pt-3">
            <h3
              id="student-upcoming-tasks"
              className="mb-2 text-xs font-semibold text-slate-500"
            >
              即将开始 · 提前关注
            </h3>
            {upcoming.length > 0 ? (
              <ul className="space-y-2">
                {upcoming.slice(0, 2).map((item) => (
                  <li
                    key={`${item.kind}:${item.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13px] font-semibold text-slate-900">
                          {item.title}
                        </span>
                        {item.kind === "exam" ? (
                          <ExamAttemptBadge
                            remaining={item.remainingAttempts}
                          />
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-slate-500">
                        {studentTaskContext(item)} ·{" "}
                        <time dateTime={item.startsAt.toISOString()}>
                          {studentTaskDate(item.startsAt)}
                        </time>{" "}
                        {item.kind === "exam" ? "开考" : "开放"}
                      </p>
                    </div>
                    <Link
                      className="inline-flex h-7 shrink-0 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
                      href={item.href}
                    >
                      查看安排
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-xl border border-slate-200/75 bg-slate-50/60 px-3 py-2.5 text-xs text-slate-500">
                近期暂无待开放的考试或问卷安排。
              </div>
            )}
          </div>
        </section>

        {/* 右栏：学习节奏与最新出分 */}
        <aside
          aria-label="学习节奏与最新出分"
          className="flex min-h-0 flex-col rounded-[14px] border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] lg:h-[468px]"
        >
          <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-slate-900">
              学习节奏与最新出分
            </h2>
            <span className="text-xs text-slate-400">实时同步</span>
          </div>

          {/* 3 格学习节奏指标 */}
          <div className="mb-3 grid shrink-0 grid-cols-3 gap-2">
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 px-3 py-2.5">
              <div className="text-[18px] leading-tight font-extrabold text-emerald-700 tabular-nums">
                {insights.attendanceRate !== null
                  ? `${insights.attendanceRate}%`
                  : "—"}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                本学期出勤率
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 px-3 py-2.5">
              <div className="text-[18px] leading-tight font-extrabold text-blue-700 tabular-nums">
                {insights.assignmentSubmittedCount}
                <span className="ml-0.5 text-xs font-semibold text-slate-500">
                  份
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                累计提交作业
              </div>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 px-3 py-2.5">
              <div className="text-[18px] leading-tight font-extrabold text-violet-700 tabular-nums">
                {insights.examAverageScore !== null
                  ? insights.examAverageScore
                  : "—"}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {insights.examScoredCount > 0
                  ? `近 ${insights.examScoredCount} 场考试均分`
                  : "考试均分"}
              </div>
            </div>
          </div>

          {/* 最新动态滚动列表 */}
          <div className="min-h-0 flex-1 [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent] overflow-y-auto pr-1">
            {insights.recentFeed.length > 0 ? (
              <ul className="space-y-2">
                {insights.recentFeed.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={withAssignmentTaskReturn(
                        studentTaskHref(item.href, query),
                        returnTo,
                      )}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-slate-50/75 px-3 py-2.5 transition-colors hover:border-slate-300 hover:bg-white"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`size-2 shrink-0 rounded-full ${FEED_DOT_CLASS[item.kind]}`}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-slate-900">
                            {item.title}
                          </div>
                          <div className="mt-0.5 truncate text-[11.5px] text-slate-500">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 text-[13px] font-extrabold tabular-nums ${FEED_BADGE_CLASS[item.badgeTone]}`}
                      >
                        {item.badgeText}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex h-full min-h-[120px] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                提交作业、参加考试或完成课堂签到后，最新动态与出分将实时汇总于此。
              </div>
            )}
          </div>

          {/* 底部固定贴齐：常用学习直达 */}
          <div className="mt-3 shrink-0 border-t border-dashed border-slate-200 pt-3">
            <div className="grid grid-cols-2 gap-2">
              <Link
                href="/student/wrong-questions"
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-white hover:text-sky-700"
              >
                <span className="inline-flex items-center gap-1.5">
                  <BookOpenCheck
                    aria-hidden="true"
                    className="size-3.5 text-rose-600"
                  />
                  错题巩固本
                </span>
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
              <Link
                href="/student/analytics"
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-white hover:text-sky-700"
              >
                <span className="inline-flex items-center gap-1.5">
                  <BarChart3
                    aria-hidden="true"
                    className="size-3.5 text-sky-600"
                  />
                  我的成绩与画像
                </span>
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
