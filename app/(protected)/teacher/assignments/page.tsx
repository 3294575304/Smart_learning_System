import { AssignmentOverview } from "@/components/assignments/assignment-overview";
import { AssignmentStatus, Role } from "@prisma/client";
import { ClipboardList, Plus, SearchX } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { AssignmentListCard } from "@/components/assignments/assignment-list-card";
import { AssignmentListBrowser } from "@/components/assignments/assignment-list-browser";
import { TeacherStudentAssignmentsView } from "@/components/assignments/student-query-view";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import {
  assignmentDisplayStatus,
  assignmentStatusOptions,
  type AssignmentFilterStatus,
} from "@/services/assignments/presentation";
import {
  assignmentListQuerySchema,
  type AssignmentListQuery,
} from "@/services/assignments/schemas";
import {
  listTeacherAssignmentFilterOptions,
  listTeacherAssignmentOverview,
  listTeacherAssignments,
} from "@/services/assignments/service";
import {
  studentListHref,
  teacherStudentQuerySchema,
} from "@/services/assignments/student-query";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";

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
  const analyticsOrigin =
    rawQuery.from === "analytics" ? resolveTeacherReturnOrigin(rawQuery) : null;
  if (rawQuery.view === "STUDENTS") {
    const studentQuery = teacherStudentQuerySchema.safeParse(
      analyticsOrigin ? { ...rawQuery, section: "ALL" } : rawQuery,
    );
    if (!studentQuery.success) notFound();
    if (
      studentQuery.data.section !== "ALL" ||
      studentQuery.data.submissionFilter !== "ALL"
    ) {
      redirect(studentListHref(studentQuery.data));
    }
    return (
      <TeacherStudentAssignmentsView
        analyticsBackHref={analyticsOrigin?.href}
        teacherId={teacher.id}
        query={studentQuery.data}
        notice={rawQuery.scopeChanged === "1"}
      />
    );
  }
  const parsed = assignmentListQuerySchema.safeParse(rawQuery);
  if (!parsed.success) notFound();
  const query = parsed.data;
  if (!Object.keys(rawQuery).length) {
    const overviewItems = await listTeacherAssignmentOverview(teacher.id);
    return <AssignmentOverview query={query} items={overviewItems} />;
  }
  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  const otherSection = query.section === "CURRENT" ? "HISTORY" : "CURRENT";
  const [
    assignments,
    otherAssignments,
    { classrooms: allClassrooms, courses },
  ] = await Promise.all([
    listTeacherAssignments(teacher.id, query, "CATALOG").catch(
      (error: unknown) => {
        if (error instanceof ResourceNotFoundError) notFound();
        throw error;
      },
    ),
    listTeacherAssignments(
      teacher.id,
      {
        section: otherSection,
        page: 1,
        pageSize: query.pageSize,
        sort: "CREATED_DESC",
        pendingOnly: false,
      },
      "CATALOG",
    ).catch(() => ({
      items: [],
      availableClassroomIds: [] as string[],
      availableHistoryStatuses: [] as AssignmentStatus[],
    })),
    listTeacherAssignmentFilterOptions(teacher.id),
  ]);
  const currentCatalog =
    query.section === "CURRENT" ? assignments : otherAssignments;
  const historyCatalog =
    query.section === "HISTORY" ? assignments : otherAssignments;
  const availableClassroomIds = new Set(assignments.availableClassroomIds);
  const selectedClassroom = query.classroomId
    ? (allClassrooms.find((item) => item.id === query.classroomId) ?? null)
    : null;
  const effectiveCourseId =
    query.courseId ??
    (selectedClassroom?.courseId &&
    courses.some((course) => course.id === selectedClassroom.courseId)
      ? selectedClassroom.courseId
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
          classroom.courseId === effectiveCourseId ||
          classroom.id === query.classroomId,
      )
    : sectionClassrooms;
  const deriveHistoryStatusOptions = (
    catalogItems: typeof assignments.items,
    selected?: AssignmentFilterStatus,
  ): AssignmentFilterStatus[] => {
    const present = new Set<AssignmentFilterStatus>();
    for (const item of catalogItems) {
      present.add(item.status as AssignmentFilterStatus);
    }
    if (selected) present.add(selected);
    const order: AssignmentFilterStatus[] = [
      "PUBLISHED",
      "REVOKED",
      "CLOSED",
      "ARCHIVED",
      "DRAFT",
    ];
    return order.filter((status) => present.has(status));
  };

  const statusOptions: AssignmentFilterStatus[] =
    query.section === "HISTORY"
      ? deriveHistoryStatusOptions(assignments.items, query.status)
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

  const mapCatalogItems = (
    catalogItems: typeof assignments.items,
    targetSection: "CURRENT" | "HISTORY",
  ) =>
    catalogItems.map((assignment) => ({
      id: assignment.id,
      title: assignment.title,
      category: assignment.category ?? "PRACTICE",
      status: assignment.status,
      displayStatus: assignmentDisplayStatus(assignment),
      classroomId: assignment.classroom.id,
      courseId:
        allClassrooms.find(
          (classroom) => classroom.id === assignment.classroom.id,
        )?.courseId ?? null,
      createdAt: assignment.createdAt.getTime(),
      publishedAt: assignment.publishedAt?.getTime() ?? null,
      dueAt: assignment.dueAt?.getTime() ?? null,
      hasPendingSubmission: assignment.hasPendingSubmission,
      card: (
        <AssignmentListCard assignment={assignment} section={targetSection} />
      ),
    }));

  const currentClassroomIds = new Set(currentCatalog.availableClassroomIds);
  const historyClassroomIds = new Set(historyCatalog.availableClassroomIds);
  const currentClassrooms = allClassrooms.filter(
    (item) => currentClassroomIds.has(item.id) || item.status === "ACTIVE",
  );
  const historyClassrooms = allClassrooms.filter(
    (item) => historyClassroomIds.has(item.id) || item.status !== "ACTIVE",
  );
  const currentStatusOptions = assignmentStatusOptions(
    currentCatalog.availableHistoryStatuses,
    query.section === "CURRENT" ? query.status : undefined,
  );
  const historyStatusOptions = deriveHistoryStatusOptions(
    historyCatalog.items,
    query.section === "HISTORY" ? query.status : undefined,
  );

  const header = (
    <PageHeader
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link className="tt-btn-cta" href="/teacher/assignments/new">
            <Plus className="h-4 w-4" />
            创建作业
          </Link>
          <TeacherBackLink href="/teacher/assignments" localNavigation>
            返回作业工作台
          </TeacherBackLink>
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
  );

  return (
    <AssignmentListBrowser
      header={header}
      initialQuery={effectiveQuery}
        initialNotice={rawQuery.scopeChanged === "1"}
        options={{
          allClassrooms,
          classrooms: sectionClassrooms,
          courses,
          statusOptions,
        }}
        sectionOptions={{
          CURRENT: {
            classrooms: currentClassrooms,
            statusOptions: currentStatusOptions,
          },
          HISTORY: {
            classrooms: historyClassrooms,
            statusOptions: historyStatusOptions,
          },
        }}
        sectionItems={{
          CURRENT: mapCatalogItems(currentCatalog.items, "CURRENT"),
          HISTORY: mapCatalogItems(historyCatalog.items, "HISTORY"),
        }}
        items={mapCatalogItems(assignments.items, query.section)}
        emptyState={
          assignments.items.length === 0 ? (
            query.pendingOnly ? (
              <EmptyState
                action={
                  <a
                    className="tt-btn-line"
                    href={queryHref(
                      { ...effectiveQuery, pendingOnly: false },
                      1,
                    )}
                  >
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
                  <a
                    className="tt-btn-line"
                    href={queryHref(
                      {
                        section: query.section,
                        page: 1,
                        pageSize: query.pageSize,
                        sort: "CREATED_DESC",
                        pendingOnly: false,
                      },
                      1,
                    )}
                  >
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
                      <a
                        className="tt-btn-line"
                        href={queryHref(
                          {
                            section: query.section,
                            page: 1,
                            pageSize: query.pageSize,
                            sort: "CREATED_DESC",
                            pendingOnly: false,
                          },
                          1,
                        )}
                      >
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
                      <a
                        className="tt-btn-line"
                        href={queryHref(
                          {
                            section: query.section,
                            page: 1,
                            pageSize: query.pageSize,
                            sort: "CREATED_DESC",
                            pendingOnly: false,
                          },
                          1,
                        )}
                      >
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
                        <a
                          className="tt-btn-line"
                          href={queryHref(
                            {
                              section: query.section,
                              page: 1,
                              pageSize: query.pageSize,
                              sort: "CREATED_DESC",
                              pendingOnly: false,
                            },
                            1,
                          )}
                        >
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
                        <Link
                          className="tt-btn"
                          href="/teacher/assignments/new"
                        >
                          创建作业
                        </Link>
                        <a
                          className="tt-btn-line"
                          href={queryHref(
                            {
                              section: query.section,
                              page: 1,
                              pageSize: query.pageSize,
                              sort: "CREATED_DESC",
                              pendingOnly: false,
                            },
                            1,
                          )}
                        >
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
                      <a
                        className="tt-btn-line"
                        href={queryHref(
                          {
                            section: query.section,
                            page: 1,
                            pageSize: query.pageSize,
                            sort: "CREATED_DESC",
                            pendingOnly: false,
                          },
                          1,
                        )}
                      >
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
                    href={queryHref(
                      { ...effectiveQuery, section: "CURRENT" },
                      1,
                    )}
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
          ) : null
        }
      />
  );
}
