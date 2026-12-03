import { EmptyState } from "@/components/dashboard/empty-state";
import { PageIndex } from "@/components/dashboard/page-index";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { ExamTypeBadge } from "@/components/exams/exam-type-badge";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import Link from "next/link";
import { Role } from "@prisma/client";
import {
  ArrowRight,
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Plus,
  SearchX,
  Upload,
  Users,
} from "lucide-react";
import { requirePageRole } from "@/services/auth/page-authorization";
import { listTeacherExams } from "@/services/exams/service";
import { CancelExamButton } from "@/components/exams/cancel-button";
import { notFound, redirect } from "next/navigation";
import {
  teacherExamListSchema,
  teacherExamStatusLabels,
} from "@/services/exams/schemas";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { prisma } from "@/lib/prisma";
import { listPaperDrafts } from "@/services/exams/paper-drafts";
import { ExamListFilters } from "@/components/exams/exam-list-filters";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { teacherCourseManagementWhere } from "@/services/courses/repository";

const EXAM_STATUS_TONES: Record<
  "UPCOMING" | "IN_PROGRESS" | "ENDED" | "CANCELLED",
  StatusTone
> = {
  UPCOMING: "info",
  IN_PROGRESS: "success",
  ENDED: "neutral",
  CANCELLED: "danger",
};

const EXAM_STATUS_ACCENTS: Record<
  "UPCOMING" | "IN_PROGRESS" | "ENDED" | "CANCELLED",
  string
> = {
  UPCOMING: "bg-sky-600/80",
  IN_PROGRESS: "bg-emerald-500/80",
  ENDED: "bg-slate-300",
  CANCELLED: "bg-rose-500/80",
};

export default async function TeacherExamsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const query = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(query);
  const scope = teacherExamListSchema.safeParse({
    fromCourseId: query.fromCourseId,
    courseId: query.courseId === "" ? undefined : query.courseId,
    classroomId: query.classroomId === "" ? undefined : query.classroomId,
    keyword: query.keyword,
    status: query.status === "" ? undefined : query.status,
    type: query.type === "" ? undefined : query.type,
  });
  if (!scope.success) notFound();
  const now = new Date();
  let exams;
  try {
    exams = await listTeacherExams(teacher.id, scope.data, now);
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  const [courses, drafts] = await Promise.all([
    prisma.course.findMany({
      where: teacherCourseManagementWhere(teacher.id),
      select: {
        id: true,
        name: true,
        term: true,
        courseNo: true,
        classrooms: {
          where: { teacherId: teacher.id, status: { not: "ARCHIVED" } },
          select: { id: true, name: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        },
      },
      orderBy: [{ name: "asc" }, { term: "desc" }, { courseNo: "asc" }],
    }),
    listPaperDrafts(teacher.id, scope.data),
  ]);
  const fromCourse = courses.find(
    (course) => course.id === scope.data.fromCourseId,
  );
  const listQuery = new URLSearchParams();
  for (const [key, value] of Object.entries(scope.data)) {
    if (value && (key !== "fromCourseId" || fromCourse))
      listQuery.set(key, value);
  }
  const classrooms = courses.flatMap((course) =>
    course.classrooms.map((classroom) => ({
      ...classroom,
      courseId: course.id,
    })),
  );
  const archivedCourseSelected = Boolean(
    scope.data.courseId &&
    !courses.some((course) => course.id === scope.data.courseId),
  );
  const archivedClassroomSelected = Boolean(
    scope.data.classroomId &&
    !classrooms.some((classroom) => classroom.id === scope.data.classroomId),
  );
  if (
    (archivedCourseSelected || archivedClassroomSelected) &&
    exams.length === 0 &&
    drafts.length === 0
  ) {
    const hasHistoricalExam =
      (scope.data.keyword || scope.data.status || scope.data.type) &&
      (
        await listTeacherExams(teacher.id, {
          courseId: scope.data.courseId,
          classroomId: scope.data.classroomId,
        })
      ).length > 0;
    if (!hasHistoricalExam) {
      if (archivedCourseSelected) listQuery.delete("courseId");
      listQuery.delete("classroomId");
      redirect(
        listQuery.size ? `/teacher/exams?${listQuery}` : "/teacher/exams",
      );
    }
  }
  const returnOriginParams = new URLSearchParams();
  for (const key of ["from", "fromCourseId", "fromClassroomId"] as const) {
    const val = query[key];
    if (typeof val === "string" && val) returnOriginParams.set(key, val);
  }
  if (fromCourse && !returnOriginParams.has("fromCourseId")) {
    returnOriginParams.set("fromCourseId", fromCourse.id);
  }
  const resetHref = returnOriginParams.size
    ? `/teacher/exams?${returnOriginParams.toString()}`
    : "/teacher/exams";
  const createContextParams = new URLSearchParams();
  if (scope.data.courseId)
    createContextParams.set("courseId", scope.data.courseId);
  if (scope.data.classroomId)
    createContextParams.set("classroomId", scope.data.classroomId);
  const newExamHref = createContextParams.size
    ? `/teacher/exams/new?${createContextParams.toString()}`
    : "/teacher/exams/new";
  const importPaperHref = createContextParams.size
    ? `/teacher/exams/import?${createContextParams.toString()}`
    : "/teacher/exams/import";
  const hasFacetFilters = Boolean(
    scope.data.keyword || scope.data.status || scope.data.type,
  );
  const hasScopeFilters = Boolean(
    scope.data.courseId || scope.data.classroomId,
  );
  const hasFilters = hasFacetFilters || hasScopeFilters;
  const selectedCourse = scope.data.courseId
    ? (courses.find((course) => course.id === scope.data.courseId) ?? null)
    : null;
  const selectedClassroom = scope.data.classroomId
    ? (classrooms.find(
        (classroom) => classroom.id === scope.data.classroomId,
      ) ?? null)
    : null;
  const selectedCourseHasClassrooms = selectedCourse
    ? selectedCourse.classrooms.length > 0
    : true;
  const showFilters = hasFilters || exams.length > 0 || drafts.length > 0;
  const createdTitle = typeof query.created === "string" ? query.created : "";
  const pageSize = 15;
  const totalPages = Math.max(1, Math.ceil(exams.length / pageSize));
  const rawPage = typeof query.page === "string" ? query.page : "";
  const currentPage = /^\d+$/.test(rawPage)
    ? Math.min(totalPages, Math.max(1, Number(rawPage)))
    : 1;
  const pagedExams = exams.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const pageHref = (nextPage: number) => {
    const params = new URLSearchParams(listQuery);
    for (const key of ["from", "fromCourseId", "fromClassroomId"] as const) {
      const val = query[key];
      if (typeof val === "string" && val) params.set(key, val);
    }
    if (nextPage > 1) params.set("page", String(nextPage));
    else params.delete("page");
    return params.size
      ? `/teacher/exams?${params.toString()}`
      : "/teacher/exams";
  };
  const summaryParts = [
    hasFilters ? `筛选出 ${exams.length} 场考试` : `共 ${exams.length} 场考试`,
  ];
  if (drafts.length > 0) summaryParts.push(`${drafts.length} 份试卷草稿`);
  const summaryLine = summaryParts.join(" · ");
  return (
    <section className="w-full min-w-0 space-y-5">
      {createdTitle ? (
        <div
          role="status"
          className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            「{createdTitle}」已创建并发布，学生可在对应班级的考试列表中看到。
          </span>
        </div>
      ) : null}
      <header className="tt-phead flex-wrap">
        <div className="min-w-0">
          <h1 className="tt-h1">考试管理</h1>
          <p className="tt-sub">{summaryLine}</p>
        </div>
        <div className="tt-phead-act flex-wrap">
          <Link className="tt-btn-line" href={importPaperHref}>
            <Upload aria-hidden="true" className="size-4" />
            上传试卷
          </Link>
          <Link className="tt-btn-cta" href={newExamHref}>
            <Plus aria-hidden="true" className="size-4" />
            新建考试
          </Link>
          {returnOrigin ? (
            <TeacherBackLink href={returnOrigin.href}>
              {returnOrigin.label}
            </TeacherBackLink>
          ) : fromCourse ? (
            <TeacherBackLink href={`/teacher/courses/${fromCourse.id}`}>
              返回课程
            </TeacherBackLink>
          ) : null}
        </div>
      </header>
      {showFilters ? (
        <ExamListFilters
          key={listQuery.toString()}
          courses={courses.map(({ id, name, term, courseNo }) => ({
            id,
            name,
            term,
            courseNo,
          }))}
          classrooms={classrooms}
          scope={scope.data}
          fromCourseId={fromCourse?.id}
          archivedCourseSelected={archivedCourseSelected}
          archivedClassroomSelected={archivedClassroomSelected}
        />
      ) : null}
      {drafts.length > 0 && (
        <section
          id="exam-paper-drafts"
          className="bg-card scroll-mt-24 rounded-xl border border-slate-200 p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">试卷草稿</h2>
            <Link
              href="/teacher/exams/import"
              className="rounded text-sm font-medium text-sky-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
            >
              查看全部草稿
            </Link>
          </div>
          <ul className="grid gap-2.5 md:grid-cols-3">
            {drafts.slice(0, 3).map((draft) => (
              <li
                key={draft.id}
                className="min-w-0 rounded-lg border border-slate-200/85 bg-slate-50/75 p-3 transition-colors hover:border-sky-300 hover:bg-sky-50/40"
              >
                <Link
                  className="block rounded font-medium [overflow-wrap:anywhere] text-sky-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                  href={`/teacher/exams/drafts/${draft.id}`}
                >
                  {draft.title || draft.sourceFileName}
                </Link>
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-600">
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${
                      draft.status === "READY"
                        ? "bg-emerald-500"
                        : draft.status === "FAILED"
                          ? "bg-rose-500"
                          : "bg-amber-500"
                    }`}
                  />
                  {draft.status === "READY"
                    ? "待审核发布"
                    : draft.status === "FAILED"
                      ? "解析失败"
                      : "解析中"}{" "}
                  · {draft._count.questions} 题
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-3" aria-labelledby="exam-results">
        {showFilters ? (
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="exam-results" className="font-semibold text-slate-950">
              考试场次
            </h2>
            <p className="text-sm text-slate-600 tabular-nums">
              共 {exams.length} 场
            </p>
          </div>
        ) : (
          <h2 id="exam-results" className="sr-only">
            考试场次
          </h2>
        )}
        {exams.length ? (
          <>
            <ul className="space-y-3">
              {pagedExams.map((exam) => {
                const state = exam.cancelledAt
                  ? "CANCELLED"
                  : exam.startsAt > now
                    ? "UPCOMING"
                    : exam.endsAt > now
                      ? "IN_PROGRESS"
                      : "ENDED";
                return (
                  <li
                    key={exam.id}
                    className="bg-card relative flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 pl-5 transition-colors hover:border-sky-300"
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute inset-y-0 left-0 w-[3px] rounded-l-xl ${EXAM_STATUS_ACCENTS[state]}`}
                    />
                    <div className="min-w-0 flex-1 basis-64 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold [overflow-wrap:anywhere] text-slate-950">
                          {exam.title}
                        </h3>
                        <ExamTypeBadge type={exam.type} />
                        <StatusBadge tone={EXAM_STATUS_TONES[state]}>
                          {teacherExamStatusLabels[state]}
                        </StatusBadge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                          <BookOpenCheck
                            aria-hidden="true"
                            className="size-3.5 text-slate-400"
                          />
                          <span className="[overflow-wrap:anywhere]">
                            {exam.course.name}
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className="h-3 w-px shrink-0 bg-slate-200"
                        />
                        <span className="inline-flex items-center gap-1.5">
                          <Users
                            aria-hidden="true"
                            className="size-3.5 text-slate-400"
                          />
                          <span className="[overflow-wrap:anywhere]">
                            {exam.assignments
                              .map((item) => item.classroom.name)
                              .join("、") || "暂无教学班"}
                          </span>
                        </span>
                      </div>
                      <p className="flex items-start gap-2 text-xs text-slate-600">
                        <CalendarClock
                          aria-hidden="true"
                          className="mt-0.5 size-3.5 shrink-0 text-slate-400"
                        />
                        <span className="tabular-nums">
                          {exam.startsAt.toLocaleString("zh-CN", {
                            timeZone: "Asia/Shanghai",
                            hour12: false,
                          })}{" "}
                          至{" "}
                          {exam.endsAt.toLocaleString("zh-CN", {
                            timeZone: "Asia/Shanghai",
                            hour12: false,
                          })}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {state === "UPCOMING" && (
                        <CancelExamButton examId={exam.id} title={exam.title} />
                      )}
                      <Link
                        className="tt-btn-line"
                        href={`/teacher/exams/${exam.id}${listQuery.size ? `?${listQuery}` : ""}`}
                      >
                        场次详情{" "}
                        <ArrowRight aria-hidden="true" className="size-3.5" />
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
            <PageIndex
              ariaLabel="考试场次分页"
              hrefForPage={pageHref}
              page={currentPage}
              summary={`共 ${exams.length} 场 · 第 ${currentPage} / ${totalPages} 页`}
              totalPages={totalPages}
            />
          </>
        ) : hasFacetFilters ? (
          <EmptyState
            action={
              <Link className="tt-btn-line" href={resetHref}>
                清除筛选条件
              </Link>
            }
            description="当前筛选条件下未找到匹配考试，可调整搜索词、状态或类型，或一键清空查看全部。"
            icon={SearchX}
            title="没有符合条件的考试"
          />
        ) : hasScopeFilters ? (
          selectedCourse && !selectedCourseHasClassrooms ? (
            <EmptyState
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Link
                    className="tt-btn"
                    href={`/teacher/courses/${selectedCourse.id}`}
                  >
                    前往课程管理班级
                  </Link>
                  <Link className="tt-btn-line" href={resetHref}>
                    查看全部考试
                  </Link>
                </div>
              }
              description="该课程下当前还没有可用教学班，请先在课程中创建或关联班级后再安排考试。"
              icon={ClipboardList}
              title={`「${selectedCourse.name}」暂无教学班`}
            />
          ) : (
            <EmptyState
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Link className="tt-btn" href={newExamHref}>
                    新建考试
                  </Link>
                  <Link className="tt-btn-line" href={importPaperHref}>
                    上传试卷
                  </Link>
                  <Link className="tt-btn-line" href={resetHref}>
                    查看全部考试
                  </Link>
                </div>
              }
              description="当前课程或教学班下尚未安排考试，你可以直接新建考试或上传试卷，也可以清空筛选查看全部场次。"
              icon={ClipboardList}
              title={`「${selectedClassroom?.name ?? selectedCourse?.name ?? "当前范围"}」暂无考试安排`}
            />
          )
        ) : (
          <EmptyState
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link className="tt-btn" href="/teacher/exams/new">
                  新建考试
                </Link>
                <Link className="tt-btn-line" href="/teacher/exams/import">
                  上传试卷
                </Link>
              </div>
            }
            description="新建考试或上传试卷后，可按教学班查看答卷和成绩。"
            icon={ClipboardList}
            title="暂无考试场次"
          />
        )}
      </section>
    </section>
  );
}
