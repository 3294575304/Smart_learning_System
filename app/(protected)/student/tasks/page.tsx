import { ActivityClassroomField } from "@/components/dashboard/student-activity-filters";
import { TaskEntryCard } from "@/components/dashboard/task-entry-card";
import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { StudentAnalysisReturnLink } from "@/components/dashboard/student-analysis-return-link";
import { ExamAttemptBadge } from "@/components/exams/exam-attempt-badge";
import Link from "next/link";
import { Role } from "@prisma/client";
import { ClipboardList } from "lucide-react";
import { EmptyState } from "@/components/dashboard/empty-state";
import { StudentPageHeader } from "@/components/dashboard/student-page-header";
import {
  StudentTaskList,
  STUDENT_TASK_PRESENTATION,
} from "@/components/dashboard/student-task-list";
import {
  StudentActivityFilters,
  StudentActivityPagination,
  activityActionClass,
  activityCardClass,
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

const entries = [
  { kind: "attendance", view: "attendance" },
  { kind: "assignment", view: "assignments" },
  { kind: "exam", view: "exams" },
  { kind: "survey", view: "surveys" },
] as const;

export default async function StudentTasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const student = await requirePageRole(Role.STUDENT);
  const raw = await searchParams;
  const query = readActivityPageQuery("tasks", raw);
  const [overview, classrooms] = await Promise.all([
    readActivityPage(() => loadActivityTasks(student.id, query)),
    listStudentTaskClassrooms(student.id, query.courseId),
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
      <div className="st-task-layout lg:pt-[clamp(12px,3vh,28px)]">
        <section className="st-task-entries min-w-0" aria-label="学习任务分类">
          <ul className="st-entry-grid">
            {entries.map(({ kind, view }) => {
              const { label } = STUDENT_TASK_PRESENTATION[kind];
              return (
                <li key={kind} id={kind} className="scroll-mt-24">
                  <TaskEntryCard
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
        <div className="st-task-rail">
          <section
            className={activityCardClass + " st-pending relative"}
            aria-labelledby="student-pending-tasks"
          >
            <h2 id="student-pending-tasks" className="font-semibold">
              我的待办 <span className="st-count">{overview.pendingTotal}</span>
            </h2>
            <StudentActivityFilters
              view="tasks"
              query={query}
              classrooms={[]}
              total={overview.pagination.total}
            />

            <div className="st-pending-body">
              {!overview.items.length && (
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
              )}
              {pending.length > 0 && (
                <StudentTaskList
                  items={pending}
                  priorityId={
                    overview.pagination.page === 1 ? pending[0]?.id : undefined
                  }
                  layout="workspace"
                />
              )}

              {upcoming.length > 0 && (
                <section
                  className="mt-4 border-t pt-4"
                  aria-labelledby="student-upcoming-tasks"
                >
                  <h2
                    id="student-upcoming-tasks"
                    className="mb-3 text-lg font-semibold"
                  >
                    待开放安排
                  </h2>
                  <ul className="grid gap-3">
                    {upcoming.map((item) => (
                      <li
                        key={`${item.kind}:${item.id}`}

                        className="flex flex-wrap items-center justify-between gap-3 p-4"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-medium break-words">
                              {item.title}
                            </h3>
                            {item.kind === "exam" && (
                              <ExamAttemptBadge
                                remaining={item.remainingAttempts}
                              />
                            )}
                          </div>
                          <p className="text-sm text-slate-600">
                            {studentTaskContext(item)} ·{" "}
                            <time dateTime={item.startsAt.toISOString()}>
                              {studentTaskDate(item.startsAt)}
                            </time>{" "}
                            {item.kind === "exam" ? "开考" : "开放"}
                          </p>
                        </div>
                        <Link className={activityActionClass} href={item.href}>
                          查看安排
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <StudentActivityPagination
                view="tasks"
                query={query}
                pagination={overview.pagination}
              />
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
