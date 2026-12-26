"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  examHistorySource,
  examListStatus,
  filterExamItems,
  filterExamDrafts,
  isHistoricalExam,
  type ExamListItem,
  type ExamDraftListItem,
} from "@/services/exams/list-filter";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherAiPromoToast } from "@/components/dashboard/teacher-ai-promo-toast";
import { PageIndex } from "@/components/dashboard/page-index";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { ExamTypeBadge } from "@/components/exams/exam-type-badge";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { ClickableCard } from "@/components/ui/clickable-card";
import { AnimatedNumber } from "@/components/ui/animated-number";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Plus,
  SearchX,
} from "lucide-react";
import { CancelExamButton } from "@/components/exams/cancel-button";
import {
  teacherExamListSchema,
  teacherExamStatusLabels,
  type TeacherExamListScope,
} from "@/services/exams/schemas";
import { ExamListFilters } from "@/components/exams/exam-list-filters";
import { ExamManagementTabs } from "@/components/exams/management-tabs";

import { ExamOverview } from "./exam-overview";

interface Props {
  initialOverview?: boolean;
  initialScope: TeacherExamListScope;
  initialPage: string;
  allExams: ExamListItem[];
  allDrafts: ExamDraftListItem[];
  courses: Array<{
    id: string;
    name: string;
    term: string;
    courseNo: string;
    archived?: boolean;
    classrooms: Array<{ id: string; name: string }>;
  }>;
  historyCourses?: Array<{
    id: string;
    name: string;
    term: string;
    courseNo: string;
    archived?: boolean;
    classrooms: Array<{ id: string; name: string }>;
  }>;
  initialNow: number;
  returnOriginQuery: string;
  returnLink: ReactNode;
  createdTitle: string;
}

const EXAM_STATUS_TONES: Record<
  "UPCOMING" | "IN_PROGRESS" | "ENDED" | "CANCELLED",
  StatusTone
> = {
  UPCOMING: "info",
  IN_PROGRESS: "success",
  ENDED: "ended",
  CANCELLED: "danger",
};

export function ExamListBrowser({
  initialOverview = false,
  initialScope,
  initialPage,
  allExams,
  allDrafts,
  courses,
  historyCourses,
  initialNow,
  returnOriginQuery,
  returnLink,
  createdTitle,
}: Props) {
  const [entryContext, setEntryContext] = useState(true);
  const [overview, setOverview] = useState(initialOverview);
  const [scope, setScope] = useState(initialScope);
  const [pageValue, setPageValue] = useState(initialPage);
  const [now, setNow] = useState(initialNow);
  useEffect(() => {
    setEntryContext(true);
    setOverview(initialOverview);
    setScope(initialScope);
    setPageValue(initialPage);
    setNow(initialNow);
  }, [initialOverview, initialScope, initialPage, initialNow]);

  useEffect(() => {
    function restore() {
      const params = new URLSearchParams(window.location.search);
      const parsed = teacherExamListSchema.safeParse(
        Object.fromEntries(params),
      );
      if (parsed.success) {
        setEntryContext(params.has("from") || params.has("created"));
        setOverview(!params.size);
        setScope(parsed.data);
        setPageValue(params.get("page") ?? "");
        setNow(Date.now());
      }
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  function navigate(href: string) {
    const url = new URL(href, window.location.origin);
    if (url.searchParams.get("view") === "STUDENTS") return;
    const parsed = teacherExamListSchema.safeParse(
      Object.fromEntries(url.searchParams),
    );
    if (!parsed.success) return;
    // Keep an unfiltered list distinct from the workbench after reset or pagination.
    if (!url.searchParams.size) url.searchParams.set("page", "1");
    setScope(parsed.data);
    setPageValue(url.searchParams.get("page") ?? "");
    setNow(Date.now());
    window.history.replaceState(null, "", url.pathname + url.search);
  }

  // Both views use the same authorized catalog. Preserve native modified clicks.
  function switchView(event: React.MouseEvent<HTMLElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = (event.target as Element).closest("a");
    if (!link) return;
    const url = new URL(link.href);
    if (
      url.origin !== location.origin ||
      url.pathname !== "/teacher/exams" ||
      url.hash
    )
      return;
    if (url.searchParams.get("view") === "STUDENTS") return;
    const parsed = teacherExamListSchema.safeParse(
      Object.fromEntries(url.searchParams),
    );
    if (!parsed.success) return;
    event.preventDefault();
    window.history.pushState(null, "", url.pathname + url.search);
    setEntryContext(false);
    setOverview(!url.search);
    setScope(parsed.data);
    setPageValue(url.searchParams.get("page") ?? "");
    setNow(Date.now());
    window.scrollTo(0, 0);
  }

  if (overview)
    return (
      <div onClickCapture={switchView}>
        <ExamOverview exams={allExams} drafts={allDrafts.length} now={now} />
      </div>
    );

  const activeSection: "CURRENT" | "HISTORY" =
    scope.section === "HISTORY" ? "HISTORY" : "CURRENT";
  const currentSectionExams = allExams.filter(
    (exam) => !isHistoricalExam(exam),
  );
  const historySectionExams = allExams.filter((exam) => isHistoricalExam(exam));
  const effectiveScope: TeacherExamListScope = {
    ...scope,
    section: activeSection,
  };
  const exams = filterExamItems(allExams, effectiveScope, now);
  const drafts = filterExamDrafts(allDrafts, effectiveScope);
  const activeCourses =
    activeSection === "HISTORY" && historyCourses ? historyCourses : courses;
  const fromCourse = activeCourses.find(
    (course) => course.id === scope.fromCourseId,
  );
  const listQuery = new URLSearchParams();
  for (const [key, value] of Object.entries(scope)) {
    if (key === "pendingOnly") {
      if (value) listQuery.set("pendingOnly", "1");
    } else if (
      typeof value === "string" &&
      value &&
      (key !== "fromCourseId" || fromCourse)
    ) {
      listQuery.set(key, value);
    }
  }
  const classrooms = activeCourses.flatMap((course) =>
    course.classrooms.map((classroom) => ({
      ...classroom,
      courseId: course.id,
    })),
  );
  const archivedCourseSelected = Boolean(
    scope.courseId &&
    !activeCourses.some((course) => course.id === scope.courseId),
  );
  const archivedClassroomSelected = Boolean(
    scope.classroomId &&
    !classrooms.some((classroom) => classroom.id === scope.classroomId),
  );
  const returnOriginParams = new URLSearchParams(
    entryContext ? returnOriginQuery : "",
  );
  const resetParams = new URLSearchParams(returnOriginParams);
  if (activeSection === "HISTORY") resetParams.set("section", "HISTORY");
  const resetHref = resetParams.size
    ? `/teacher/exams?${resetParams.toString()}`
    : "/teacher/exams";
  const createContextParams = new URLSearchParams();
  if (scope.courseId) createContextParams.set("courseId", scope.courseId);
  if (scope.classroomId)
    createContextParams.set("classroomId", scope.classroomId);
  const newExamHref = createContextParams.size
    ? `/teacher/exams/new?${createContextParams.toString()}`
    : "/teacher/exams/new";
  const importPaperHref = createContextParams.size
    ? `/teacher/exams/import?${createContextParams.toString()}`
    : "/teacher/exams/import";
  const hasFacetFilters = Boolean(
    scope.keyword ||
    scope.status ||
    scope.historySource ||
    scope.type ||
    scope.pendingOnly,
  );
  const hasScopeFilters = Boolean(scope.courseId || scope.classroomId);
  const hasFilters = hasFacetFilters || hasScopeFilters;
  const selectedCourse = scope.courseId
    ? (activeCourses.find((course) => course.id === scope.courseId) ?? null)
    : null;
  const selectedClassroom = scope.classroomId
    ? (classrooms.find((classroom) => classroom.id === scope.classroomId) ??
      null)
    : null;
  const selectedCourseHasClassrooms = selectedCourse
    ? selectedCourse.classrooms.length > 0
    : true;
  const showFilters =
    activeCourses.length > 0 ||
    hasFilters ||
    exams.length > 0 ||
    drafts.length > 0;
  const hasHistoryPending = historySectionExams.some(
    (exam) => (exam.pendingWorkCount ?? 0) > 0,
  );
  const historySourcesPresent = new Set(
    historySectionExams.map((exam) => examHistorySource(exam)),
  );
  const showHistorySourceToggle = historySourcesPresent.size > 1;

  function switchSectionLocally(
    nextSection: "CURRENT" | "HISTORY",
    href: string,
  ) {
    setScope((prev) => ({
      fromCourseId: prev.fromCourseId,
      courseId: prev.courseId,
      section: nextSection,
    }));
    setPageValue("");
    setNow(Date.now());
    window.history.replaceState(null, "", href);
  }

  const pageSize = 15;
  const totalPages = Math.max(1, Math.ceil(exams.length / pageSize));
  const rawPage = pageValue;
  const currentPage = /^\d+$/.test(rawPage)
    ? Math.min(totalPages, Math.max(1, Number(rawPage)))
    : 1;
  const pagedExams = exams.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const pageHref = (nextPage: number) => {
    const params = new URLSearchParams(listQuery);
    for (const [key, value] of returnOriginParams) params.set(key, value);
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
    <section
      className="w-full min-w-0 space-y-5"
      onClickCapture={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
          return;
        const anchor = (event.target as Element).closest("a");
        if (!anchor) return;
        const url = new URL(anchor.href);
        if (
          url.origin !== window.location.origin ||
          url.pathname !== "/teacher/exams" ||
          url.hash
        )
          return;
        if (anchor.closest("[data-exam-overview]")) return switchView(event);
        if (url.searchParams.get("view") === "STUDENTS") return;
        event.preventDefault();
        navigate(url.pathname + url.search);
      }}
    >
      {entryContext && createdTitle ? (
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
          <Link prefetch={false} className="tt-btn-cta" href={newExamHref}>
            <Plus aria-hidden="true" className="size-4" />
            新建考试
          </Link>
          <span data-exam-overview className="inline-flex">
            <TeacherBackLink href="/teacher/exams">
              返回考试工作台
            </TeacherBackLink>
          </span>
          {entryContext && returnLink ? (
            returnLink
          ) : fromCourse ? (
            <TeacherBackLink href={`/teacher/courses/${fromCourse.id}`}>
              返回课程
            </TeacherBackLink>
          ) : null}
        </div>
      </header>
      <ExamManagementTabs
        view="EXAMS"
        section={activeSection}
        courseId={scope.courseId}
        classroomId={scope.classroomId}
        currentCount={currentSectionExams.length}
        historyCount={historySectionExams.length}
        onSelectSection={switchSectionLocally}
      />
      {showFilters ? (
        <ExamListFilters
          courses={activeCourses.map(
            ({ id, name, term, courseNo, archived }) => ({
              id,
              name,
              term,
              courseNo,
              archived,
            }),
          )}
          classrooms={classrooms}
          scope={scope}
          section={activeSection}
          hasPendingItems={
            activeSection === "HISTORY" ? hasHistoryPending : true
          }
          showHistorySourceToggle={showHistorySourceToggle}
          fromCourseId={fromCourse?.id}
          archivedCourseSelected={archivedCourseSelected}
          archivedClassroomSelected={archivedClassroomSelected}
          onNavigate={navigate}
          returnOrigin={entryContext ? returnOriginQuery : ""}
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
              prefetch={false}
              href="/teacher/exams/drafts"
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
                  prefetch={false}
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
      {(() => {
        const upcomingCount = exams.filter(
          (exam) => examListStatus(exam, now) === "UPCOMING",
        ).length;
        const ongoingCount = exams.filter(
          (exam) => examListStatus(exam, now) === "IN_PROGRESS",
        ).length;
        const endedCount = exams.filter(
          (exam) => examListStatus(exam, now) === "ENDED",
        ).length;
        const cancelledCount = exams.filter(
          (exam) => examHistorySource(exam) === "CANCELLED",
        ).length;
        const archivedClassCount = Math.max(0, exams.length - cancelledCount);
        const relatedClassroomCount = new Set(
          exams.flatMap((exam) =>
            exam.assignments.map((item) => item.classroom.id),
          ),
        ).size;

        return (
          <div className="tt-split-b">
            <section className="tt-split-b-main" aria-labelledby="exam-results">
              {showFilters ? (
                <div className="flex items-baseline justify-between gap-3">
                  <h2
                    id="exam-results"
                    className="font-semibold text-slate-950"
                  >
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
                    {pagedExams.map((exam, idx) => {
                      const state = examListStatus(exam, now);
                      const examHref = `/teacher/exams/${exam.id}${listQuery.size ? `?${listQuery}` : ""}`;
                      const classroomNames =
                        exam.assignments
                          .filter(
                            (assignment) =>
                              !scope.classroomId ||
                              assignment.classroom.id === scope.classroomId,
                          )
                          .map((item) => item.classroom.name)
                          .join("、") || "暂无教学班";
                      const durationMinutes = Math.max(
                        1,
                        Math.round(
                          (exam.endsAt.getTime() - exam.startsAt.getTime()) /
                            60000,
                        ),
                      );
                      return (
                        <ClickableCard
                          as="li"
                          data-chart-motion="true"
                          href={examHref}
                          key={exam.id}
                          style={{
                            animation: `slFadeSlide 420ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(idx, 8) * 45}ms both`,
                          }}
                          className="bg-card relative flex flex-col gap-3.5 rounded-[14px] border border-slate-200/90 px-5 py-4 transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_10px_24px_-14px_rgb(15_23_42/0.12)]"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-[15.5px] font-bold [overflow-wrap:anywhere] text-slate-950">
                                  {exam.title}
                                </h3>
                                <ExamTypeBadge type={exam.type} />
                                <StatusBadge tone={EXAM_STATUS_TONES[state]}>
                                  {teacherExamStatusLabels[state]}
                                </StatusBadge>
                              </div>
                              <p className="text-xs text-slate-500">
                                {exam.course.name} · {classroomNames}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {state === "UPCOMING" && (
                                <CancelExamButton
                                  examId={exam.id}
                                  title={exam.title}
                                />
                              )}
                              <Link
                                prefetch={false}
                                className="tt-btn inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold"
                                href={examHref}
                              >
                                考务与成绩
                                <ArrowRight
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              </Link>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 rounded-[10px] border border-slate-100 bg-slate-50/90 px-3.5 py-2.5 sm:grid-cols-4">
                            <div className="min-w-0 sm:col-span-2">
                              <div className="text-[11px] text-slate-500">
                                考试时间
                              </div>
                              <div className="mt-0.5 truncate text-xs font-semibold text-slate-900 tabular-nums">
                                {exam.startsAt.toLocaleString("zh-CN", {
                                  timeZone: "Asia/Shanghai",
                                  hour12: false,
                                })}{" "}
                                –{" "}
                                {exam.endsAt.toLocaleString("zh-CN", {
                                  timeZone: "Asia/Shanghai",
                                  hour12: false,
                                })}
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-500">
                                考试时长
                              </div>
                              <div className="mt-0.5 text-xs font-semibold text-slate-900 tabular-nums">
                                {durationMinutes} 分钟
                              </div>
                            </div>
                            <div>
                              <div className="text-[11px] text-slate-500">
                                参考班级
                              </div>
                              <div className="mt-0.5 truncate text-xs font-semibold text-slate-900 tabular-nums">
                                {exam.assignments.length} 个教学班
                              </div>
                            </div>
                          </div>
                        </ClickableCard>
                      );
                    })}
                  </ul>
                  <PageIndex
                    ariaLabel="考试场次分页"
                    hrefForPage={pageHref}
                    page={currentPage}
                    summary={`共 ${exams.length} 场 · 第 ${currentPage} / ${totalPages} 页`}
                    totalPages={totalPages}
                    nativeNavigation
                  />
                </>
              ) : hasFacetFilters ? (
                <EmptyState
                  action={
                    <Link
                      prefetch={false}
                      className="tt-btn-line"
                      href={resetHref}
                    >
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
                          prefetch={false}
                          className="tt-btn"
                          href={`/teacher/courses/${selectedCourse.id}`}
                        >
                          前往课程管理班级
                        </Link>
                        <Link
                          prefetch={false}
                          className="tt-btn-line"
                          href={resetHref}
                        >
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
                        <Link
                          prefetch={false}
                          className="tt-btn"
                          href={newExamHref}
                        >
                          新建考试
                        </Link>
                        <Link
                          prefetch={false}
                          className="tt-btn-line"
                          href={importPaperHref}
                        >
                          上传试卷
                        </Link>
                        <Link
                          prefetch={false}
                          className="tt-btn-line"
                          href={resetHref}
                        >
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
                      <Link
                        prefetch={false}
                        className="tt-btn"
                        href="/teacher/exams/new"
                      >
                        新建考试
                      </Link>
                      <Link
                        prefetch={false}
                        className="tt-btn-line"
                        href="/teacher/exams/import"
                      >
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

            <aside aria-label="考务状态一览" className="tt-split-b-side">
              <div
                className="tt-side-card"
                data-chart-motion="true"
                style={{
                  animation:
                    "slFadeSlide 420ms cubic-bezier(0.22, 1, 0.36, 1) 80ms both",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[13.5px] font-bold text-slate-900">
                    考务状态一览
                  </h2>
                  <span className="text-[11.5px] text-slate-400">
                    {activeSection === "HISTORY" ? "历史归档" : "当前学期"}
                  </span>
                </div>
                {activeSection === "HISTORY" ? (
                  <>
                    <div className="tt-side-kpi-grid">
                      <div className="tt-side-kpi">
                        <div className="tt-side-kpi-num">
                          <AnimatedNumber value={exams.length} />
                        </div>
                        <div className="tt-side-kpi-lbl">历史考试总数</div>
                      </div>
                      <div className="tt-side-kpi">
                        <div className="tt-side-kpi-num text-sky-700">
                          <AnimatedNumber value={archivedClassCount} />
                        </div>
                        <div className="tt-side-kpi-lbl">结课归档考试</div>
                      </div>
                      <div className="tt-side-kpi">
                        <div className="tt-side-kpi-num text-rose-700">
                          <AnimatedNumber value={cancelledCount} />
                        </div>
                        <div className="tt-side-kpi-lbl">已取消考试</div>
                      </div>
                      <div className="tt-side-kpi">
                        <div className="tt-side-kpi-num">
                          <AnimatedNumber value={relatedClassroomCount} />
                        </div>
                        <div className="tt-side-kpi-lbl">关联教学班</div>
                      </div>
                    </div>
                    {exams.length > 0 ? (
                      <div className="mt-1 space-y-1.5 border-t border-slate-100 pt-2.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                          <span>来源构成</span>
                          <span>
                            归档{" "}
                            {Math.round(
                              (archivedClassCount / exams.length) * 100,
                            )}
                            % · 取消{" "}
                            {Math.round((cancelledCount / exams.length) * 100)}%
                          </span>
                        </div>
                        <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                          {archivedClassCount > 0 ? (
                            <span
                              data-chart-motion="true"
                              className="h-full bg-sky-600"
                              style={{
                                width: `${(archivedClassCount / exams.length) * 100}%`,
                                transformOrigin: "left",
                                animation:
                                  "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) 120ms both",
                              }}
                            />
                          ) : null}
                          {cancelledCount > 0 ? (
                            <span
                              data-chart-motion="true"
                              className="h-full bg-rose-400"
                              style={{
                                width: `${(cancelledCount / exams.length) * 100}%`,
                                transformOrigin: "left",
                                animation:
                                  "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) 180ms both",
                              }}
                            />
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    <div className="tt-side-kpi-grid">
                      <div className="tt-side-kpi">
                        <div className="tt-side-kpi-num">
                          <AnimatedNumber value={exams.length} />
                        </div>
                        <div className="tt-side-kpi-lbl">考试总场次</div>
                      </div>
                      <div className="tt-side-kpi">
                        <div className="tt-side-kpi-num text-amber-700">
                          <AnimatedNumber value={upcomingCount} />
                        </div>
                        <div className="tt-side-kpi-lbl">即将开考</div>
                      </div>
                      <div className="tt-side-kpi">
                        <div className="tt-side-kpi-num text-emerald-700">
                          <AnimatedNumber value={ongoingCount} />
                        </div>
                        <div className="tt-side-kpi-lbl">进行中</div>
                      </div>
                      <div className="tt-side-kpi">
                        <div className="tt-side-kpi-num">
                          <AnimatedNumber value={endedCount} />
                        </div>
                        <div className="tt-side-kpi-lbl">已结束</div>
                      </div>
                    </div>
                    {exams.length > 0 ? (
                      <div className="mt-1 space-y-1.5 border-t border-slate-100 pt-2.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                          <span>场次分布</span>
                          <span>
                            待考{" "}
                            {Math.round((upcomingCount / exams.length) * 100)}%
                            · 进行中{" "}
                            {Math.round((ongoingCount / exams.length) * 100)}% ·
                            已结束{" "}
                            {Math.round((endedCount / exams.length) * 100)}%
                          </span>
                        </div>
                        <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                          {upcomingCount > 0 ? (
                            <span
                              data-chart-motion="true"
                              className="h-full bg-amber-500"
                              style={{
                                width: `${(upcomingCount / exams.length) * 100}%`,
                                transformOrigin: "left",
                                animation:
                                  "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) 120ms both",
                              }}
                            />
                          ) : null}
                          {ongoingCount > 0 ? (
                            <span
                              data-chart-motion="true"
                              className="h-full bg-emerald-500"
                              style={{
                                width: `${(ongoingCount / exams.length) * 100}%`,
                                transformOrigin: "left",
                                animation:
                                  "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) 180ms both",
                              }}
                            />
                          ) : null}
                          {endedCount > 0 ? (
                            <span
                              data-chart-motion="true"
                              className="h-full bg-slate-400"
                              style={{
                                width: `${(endedCount / exams.length) * 100}%`,
                                transformOrigin: "left",
                                animation:
                                  "chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) 240ms both",
                              }}
                            />
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </>
                )}
              </div>

              <div className="tt-side-card">
                <h2 className="text-[13px] font-bold text-slate-900">
                  考务快捷操作
                </h2>
                <div className="tt-side-list">
                  <Link
                    prefetch={false}
                    className="tt-side-list-item"
                    href={newExamHref}
                  >
                    <span>从题库组卷新建考试</span>
                    <span className="font-semibold text-slate-900">前往 →</span>
                  </Link>
                  <Link
                    prefetch={false}
                    className="tt-side-list-item"
                    href={importPaperHref}
                  >
                    <span>上传已有试卷自动解析</span>
                    <span className="font-semibold text-slate-900">上传 →</span>
                  </Link>
                  <Link
                    prefetch={false}
                    className="tt-side-list-item"
                    href="/teacher/exams?view=STUDENTS"
                  >
                    <span>按学生查询考试明细</span>
                    <span className="font-semibold text-slate-900">查询 →</span>
                  </Link>
                  <Link
                    prefetch={false}
                    className="tt-side-list-item"
                    href="/teacher/exams/drafts"
                  >
                    <span>试卷草稿箱（{drafts.length} 份）</span>
                    <span className="font-semibold text-slate-900">查看 →</span>
                  </Link>
                </div>
              </div>

              <TeacherAiPromoToast
                badge="考前核查建议"
                ctaLabel="+ 新建考试 →"
                description="确认试卷满分与及格线无误，开考后系统将自动完成客观题判分并汇总成绩分析。"
                href={newExamHref}
                prefetch={false}
                storageKey="zhixue:teacher-exams-tip-toast-dismissed"
                title="发布前核对考试时段与班级名单"
              />
            </aside>
          </div>
        );
      })()}
    </section>
  );
}
