import { Role } from "@prisma/client";
import { ClipboardList, Plus, SearchX } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { AssignmentListCard } from "@/components/assignments/assignment-list-card";
import { AssignmentListFilters } from "@/components/assignments/assignment-list-filters";
import { AssignmentManagementTabs } from "@/components/assignments/management-tabs";
import { TeacherStudentAssignmentsView } from "@/components/assignments/student-query-view";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageIndex } from "@/components/dashboard/page-index";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import {
  assignmentStatusOptions,
  type AssignmentFilterStatus,
} from "@/services/assignments/presentation";
import {
  assignmentListQuerySchema,
  type AssignmentListQuery,
} from "@/services/assignments/schemas";
import { listTeacherAssignments } from "@/services/assignments/service";
import {
  studentListHref,
  teacherStudentQuerySchema,
} from "@/services/assignments/student-query";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { listTeacherClassrooms } from "@/services/classrooms/service";
import { listTeacherCourses } from "@/services/courses/service";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function queryHref(query: AssignmentListQuery, page: number): string {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(query.pageSize),
    sort: query.sort,
    section: query.section,
  });
  if (query.status) params.set("status", query.status);
  if (query.category) params.set("category", query.category);
  if (query.classroomId) params.set("classroomId", query.classroomId);
  if (query.courseId) params.set("courseId", query.courseId);
  if (query.keyword) params.set("keyword", query.keyword);
  if (query.pendingOnly) params.set("pendingOnly", "1");
  return `/teacher/assignments?${params.toString()}`;
}

export default async function TeacherAssignmentsPage({ searchParams }: Props) {
  const teacher = await requirePageRole(Role.TEACHER);
  const rawQuery = await searchParams;
  if (
    rawQuery.view !== undefined &&
    rawQuery.view !== "ASSIGNMENTS" &&
    rawQuery.view !== "STUDENTS"
  )
    notFound();
  if (rawQuery.view === "STUDENTS") {
    const studentQuery = teacherStudentQuerySchema.safeParse(rawQuery);
    if (!studentQuery.success) notFound();
    if (
      studentQuery.data.section !== "ALL" ||
      studentQuery.data.submissionFilter !== "ALL"
    ) {
      redirect(studentListHref(studentQuery.data));
    }
    return (
      <TeacherStudentAssignmentsView
        teacherId={teacher.id}
        query={studentQuery.data}
        notice={rawQuery.scopeChanged === "1"}
      />
    );
  }
  const parsed = assignmentListQuerySchema.safeParse(rawQuery);
  if (!parsed.success) notFound();
  const query = parsed.data;
  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  const [assignments, allClassrooms, courses] = await Promise.all([
    listTeacherAssignments(teacher.id, query).catch((error: unknown) => {
      if (error instanceof ResourceNotFoundError) notFound();
      throw error;
    }),
    listTeacherClassrooms(teacher.id, true),
    listTeacherCourses(teacher.id),
  ]);
  const lastPage = Math.max(1, assignments.pagination.totalPages);
  if (query.page > lastPage) redirect(queryHref(query, lastPage));
  const availableClassroomIds = new Set(assignments.availableClassroomIds);
  const selectedClassroom = query.classroomId
    ? (allClassrooms.find((item) => item.id === query.classroomId) ?? null)
    : null;
  const effectiveCourseId =
    query.courseId ??
    (selectedClassroom?.course?.id &&
    courses.some((course) => course.id === selectedClassroom.course?.id)
      ? selectedClassroom.course.id
      : undefined);
  const effectiveQuery: AssignmentListQuery = {
    ...query,
    courseId: effectiveCourseId,
  };
  const selectedCourse = effectiveCourseId
    ? (courses.find((course) => course.id === effectiveCourseId) ?? null)
    : null;
  const sectionClassrooms = allClassrooms.filter((item) => {
    if (item.id === query.classroomId) return true;
    if (availableClassroomIds.has(item.id)) return true;
    return query.section === "CURRENT"
      ? item.status === "ACTIVE"
      : item.status !== "ACTIVE";
  });
  const classrooms = effectiveCourseId
    ? sectionClassrooms.filter(
        (classroom) =>
          classroom.course?.id === effectiveCourseId ||
          classroom.id === query.classroomId,
      )
    : sectionClassrooms;
  const statusOptions: AssignmentFilterStatus[] =
    query.section === "HISTORY"
      ? ([
          "DRAFT",
          "PUBLISHED",
          ...assignments.availableHistoryStatuses,
        ] as AssignmentFilterStatus[])
      : assignmentStatusOptions(
          assignments.availableHistoryStatuses,
          query.status,
        );
  const hasSearchOrFacetFilters = Boolean(
    query.keyword ||
    query.category ||
    query.status ||
    query.pendingOnly ||
    query.sort !== "CREATED_DESC",
  );
  const hasScopeFilter = Boolean(effectiveCourseId || query.classroomId);
  const hasFilters = hasSearchOrFacetFilters || hasScopeFilter;
  const showFilters = hasFilters || assignments.pagination.total > 0;
  const pendingToggleHref = queryHref(
    { ...effectiveQuery, pendingOnly: !query.pendingOnly },
    1,
  );
  const resetHref = queryHref(
    {
      ...effectiveQuery,
      keyword: undefined,
      courseId: undefined,
      classroomId: undefined,
      category: undefined,
      status: undefined,
      pendingOnly: false,
      sort: "CREATED_DESC",
    },
    1,
  );

  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link className="tt-btn-cta" href="/teacher/assignments/new">
              <Plus className="h-4 w-4" />
              创建作业
            </Link>
            {returnOrigin ? (
              <TeacherBackLink href={returnOrigin.href}>
                {returnOrigin.label}
              </TeacherBackLink>
            ) : null}
          </div>
        }
        description="当前作业用于日常教学；班级结课或关闭后，作业自动转入历史，仍可批改和发布成绩。"
        title="作业管理"
      />

      <AssignmentManagementTabs
        view="ASSIGNMENTS"
        section={query.section}
        category={query.category}
        courseId={effectiveCourseId}
        classroomId={query.classroomId}
      />
      {query.section === "HISTORY" ? (
        <p className="text-sm text-slate-500">
          历史作业仅用于归档查看，可继续批改和发布成绩；学生不能继续作答。已撤销的作业会直接删除，不会出现在这里。
        </p>
      ) : null}
      {showFilters ? (
        <>
          <AssignmentListFilters
            allClassrooms={allClassrooms.map((item) => ({
              id: item.id,
              courseId: item.course?.id ?? null,
            }))}
            classrooms={classrooms.map((item) => ({
              id: item.id,
              name: item.name,
              status: item.status,
              courseId: item.course?.id ?? null,
            }))}
            courses={courses.map((course) => ({
              id: course.id,
              name: course.name,
              term: course.term,
            }))}
            notice={rawQuery.scopeChanged === "1"}
            pendingToggleHref={pendingToggleHref}
            query={effectiveQuery}
            resetHref={resetHref}
            statusOptions={statusOptions}
          />

          <div className="text-muted-foreground flex items-center justify-between text-sm">
            <span>共 {assignments.pagination.total} 份作业</span>
            <span className="text-xs tabular-nums">
              第 {assignments.pagination.page} /{" "}
              {Math.max(assignments.pagination.totalPages, 1)} 页
            </span>
          </div>
        </>
      ) : null}

      {assignments.items.length === 0 ? (
        query.pendingOnly ? (
          <EmptyState
            action={
              <a className="tt-btn-line" href={pendingToggleHref}>
                关闭待批改筛选
              </a>
            }
            description="当前范围内暂无待批改提交。关闭该筛选可查看同一范围内的其他作业。"
            icon={SearchX}
            title="暂无待批改作业"
          />
        ) : hasSearchOrFacetFilters ? (
          <EmptyState
            action={
              <a className="tt-btn-line" href={resetHref}>
                清除筛选条件
              </a>
            }
            description="当前筛选条件下未找到匹配作业，可调整搜索词、类别或状态，或一键清空查看全部。"
            icon={SearchX}
            title="没有符合条件的作业"
          />
        ) : hasScopeFilter ? (
          query.section === "CURRENT" &&
          selectedClassroom &&
          selectedClassroom.status !== "ACTIVE" ? (
            <EmptyState
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Link
                    className="tt-btn"
                    href={queryHref(
                      { ...effectiveQuery, section: "HISTORY" },
                      1,
                    )}
                  >
                    查看该班历史作业
                  </Link>
                  <a className="tt-btn-line" href={resetHref}>
                    查看全部当前作业
                  </a>
                </div>
              }
              description="该班级已结课或归档，相关作业已自动转入「历史作业」，切换后可继续查看、批改或公布成绩。"
              icon={ClipboardList}
              title={`「${selectedClassroom.name}」已结课，暂无当前作业`}
            />
          ) : query.section === "CURRENT" && selectedClassroom ? (
            <EmptyState
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Link
                    className="tt-btn"
                    href={`/teacher/assignments/new?classroomId=${selectedClassroom.id}`}
                  >
                    为该班级创建作业
                  </Link>
                  <a className="tt-btn-line" href={resetHref}>
                    查看全部作业
                  </a>
                </div>
              }
              description={`${selectedCourse ? `所属课程：${selectedCourse.name}。` : ""}该班级目前尚未布置当前作业，可直接创建第一份作业，或清空筛选查看全部作业。`}
              icon={ClipboardList}
              title={`「${selectedClassroom.name}」尚未布置作业`}
            />
          ) : query.section === "CURRENT" && selectedCourse ? (
            classrooms.length === 0 ? (
              <EmptyState
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Link
                      className="tt-btn"
                      href={`/teacher/courses/${selectedCourse.id}`}
                    >
                      前往课程管理班级
                    </Link>
                    <a className="tt-btn-line" href={resetHref}>
                      查看全部作业
                    </a>
                  </div>
                }
                description="该课程下当前还没有授课中的教学班，请先在课程中创建或关联班级后再布置作业。"
                icon={ClipboardList}
                title={`「${selectedCourse.name}」暂无授课中班级`}
              />
            ) : (
              <EmptyState
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Link className="tt-btn" href="/teacher/assignments/new">
                      创建作业
                    </Link>
                    <a className="tt-btn-line" href={resetHref}>
                      查看全部作业
                    </a>
                  </div>
                }
                description="该课程下的教学班目前尚未布置作业，可直接创建第一份作业，或清空筛选查看全部作业。"
                icon={ClipboardList}
                title={`「${selectedCourse.name}」尚未布置作业`}
              />
            )
          ) : (
            <EmptyState
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Link
                    className="tt-btn-line"
                    href={queryHref(
                      { ...effectiveQuery, section: "CURRENT" },
                      1,
                    )}
                  >
                    查看当前作业
                  </Link>
                  <a className="tt-btn-line" href={resetHref}>
                    查看全部历史作业
                  </a>
                </div>
              }
              description="班级结课或归档后，相关作业会自动转入这里；授课中的作业可在「当前作业」中查看。"
              icon={ClipboardList}
              title={`「${selectedClassroom?.name ?? selectedCourse?.name ?? "当前范围"}」暂无历史作业`}
            />
          )
        ) : query.section === "HISTORY" ? (
          <EmptyState
            action={
              <Link
                className="tt-btn-line"
                href={queryHref({ ...effectiveQuery, section: "CURRENT" }, 1)}
              >
                查看当前作业
              </Link>
            }
            description="班级结课或关闭后，相关作业会自动显示在这里。"
            icon={ClipboardList}
            title="暂无历史作业"
          />
        ) : (
          <EmptyState
            action={
              <Link className="tt-btn" href="/teacher/assignments/new">
                创建作业
              </Link>
            }
            description="创建第一份作业并发布到教学班后，可在此查看作答进度与批改成绩。"
            icon={ClipboardList}
            title="暂无作业"
          />
        )
      ) : (
        <div className="space-y-3">
          {assignments.items.map((assignment) => (
            <AssignmentListCard
              key={assignment.id}
              assignment={assignment}
              section={query.section}
            />
          ))}
        </div>
      )}

      {assignments.pagination.totalPages > 1 ? (
        <PageIndex
          ariaLabel="作业分页"
          hrefForPage={(page) => queryHref(query, page)}
          page={assignments.pagination.page}
          totalPages={assignments.pagination.totalPages}
        />
      ) : null}
    </section>
  );
}
