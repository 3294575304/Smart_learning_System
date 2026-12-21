import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { StudentAnalysisReturnLink } from "@/components/dashboard/student-analysis-return-link";
import { ArrowLeft, Sparkles } from "lucide-react";
import { readStudentAnalysisReturn } from "@/services/student-experience/analysis-navigation";
import { StudentCourseReturnLink } from "@/components/dashboard/student-course-return-link";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { ReviewTabs } from "@/components/wrong-questions/review-tabs";
import { FavoriteCenter } from "@/components/question-favorites/favorite-center";
import { StudentQuestionBankWorkbench } from "@/components/wrong-questions/student-question-bank-workbench";
import { listReviewChapters } from "@/services/review/chapters";
import { Role } from "@prisma/client";

import { StudentPageHeader as PageHeader } from "@/components/dashboard/student-page-header";
import { WrongQuestionFilters } from "@/components/wrong-questions/wrong-question-filters";
import { WrongQuestionList } from "@/components/wrong-questions/wrong-question-list";
import { WrongQuestionPagination } from "@/components/wrong-questions/wrong-question-pagination";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  wrongQuestionListQuerySchema,
  type WrongQuestionListQuery,
} from "@/services/wrong-questions/schemas";
import {
  getStudentWrongQuestionWorkbench,
  listWrongQuestions,
} from "@/services/wrong-questions/service";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValues(
  input: Record<string, string | string[] | undefined>,
): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [
      key,
      Array.isArray(value) ? value[0] : value,
    ]),
  );
}

function hasActiveFilters(query: WrongQuestionListQuery): boolean {
  return Boolean(
    query.source ||
    query.keyword ||
    query.classroomId ||
    query.courseId ||
    query.knowledgePointId ||
    query.chapterId ||
    query.type ||
    query.isMastered !== undefined ||
    query.recentDays,
  );
}

export default async function StudentWrongQuestionsPage({
  searchParams,
}: Props) {
  const student = await requirePageRole(Role.STUDENT);
  const raw = firstValues(await searchParams);
  const showQuestionList =
    raw.view === "list" ||
    Boolean(
      raw.isMastered ||
      raw.courseId ||
      raw.source ||
      raw.type ||
      raw.keyword ||
      raw.chapterId ||
      raw.knowledgePointId ||
      raw.recentDays ||
      raw.classroomId ||
      raw.page,
    );
  raw.group = raw.group === "source" ? "source" : "question";
  const favorites = raw.view === "favorites";
  const {
    view: _view,
    returnTo: homeReturn,
    analysisReturn: rawAnalysisReturn,
    backCourseId: _backCourseId,
    backClassroomId: _backClassroomId,
    ...filters
  } = raw;
  const analysisReturn = readStudentAnalysisReturn(rawAnalysisReturn);
  const returnAction = analysisReturn ? (
    <StudentAnalysisReturnLink href={analysisReturn} />
  ) : !_backCourseId || !_backClassroomId ? (
    <StudentHomeBack returnTo={homeReturn} />
  ) : (
    <StudentCourseReturnLink
      hideFallback
      courseId={_backCourseId}
      classroomId={_backClassroomId}
    />
  );
  if (!favorites && filters.isMastered === undefined)
    filters.isMastered = "false";
  if (filters.isMastered === "all") delete filters.isMastered;
  void _view;
  const parsed = wrongQuestionListQuerySchema.safeParse(
    favorites ? {} : filters,
  );
  if (!parsed.success)
    return (
      <section className="st-review-workspace mx-auto max-w-[1440px] min-w-0 space-y-4">
        <PageHeader
          actions={returnAction}
          title="我的题库"
          description="请检查筛选条件。"
        />
        <ReviewTabs favorites={favorites} />
        <p role="alert" className="rounded-xl border bg-white p-5">
          筛选参数无效，未查询任何记录。
          <Link
            className="ml-2 text-sky-700 underline"
            href="/student/wrong-questions"
          >
            重新选择筛选
          </Link>
        </p>
      </section>
    );
  return (
    <section className="st-review-workspace mx-auto max-w-[1440px] min-w-0 space-y-4">
      <div
        className="rounded-[22px] border border-slate-900/[0.08] px-6 py-5 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)]"
        data-chart-motion="true"
        style={{
          background:
            "radial-gradient(circle at 92% 16%, rgba(14, 165, 233, 0.13), transparent 46%), radial-gradient(circle at 8% 92%, rgba(20, 184, 166, 0.09), transparent 42%), #ffffff",
          animation: "slFadeSlide 340ms cubic-bezier(0.22, 1, 0.36, 1) both",
        }}
      >
        <PageHeader
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {!favorites && showQuestionList ? (
                <Link
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
                  href="/student/wrong-questions"
                >
                  <ArrowLeft aria-hidden="true" className="size-3.5" />
                  返回题库概览
                </Link>
              ) : null}
              {returnAction}
            </div>
          }
          description="集中沉淀错题与收藏题目，按题型统计概览并进入列表逐题巩固。"
          title={
            !favorites && showQuestionList ? "我的题库 · 错题列表" : "我的题库"
          }
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/[0.06] pt-3.5">
          <ReviewTabs favorites={favorites} />
          <Link
            className="bg-brand hover:bg-brand-strong inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition"
            href="/student/recommendations?view=generate"
          >
            <Sparkles aria-hidden="true" className="size-3.5" />
            薄弱专项巩固
          </Link>
        </div>
      </div>
      {favorites ? (
        <FavoriteCenter enabled />
      ) : !showQuestionList ? (
        <Suspense
          fallback={
            <div
              aria-label="正在加载题库概览"
              className="space-y-4"
              role="status"
            >
              <div className="h-52 animate-pulse rounded-2xl border border-slate-900/[0.08] bg-white p-5" />
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="h-64 animate-pulse rounded-2xl border border-slate-900/[0.08] bg-white p-5" />
                <div className="h-64 animate-pulse rounded-2xl border border-slate-900/[0.08] bg-white p-5" />
              </div>
            </div>
          }
        >
          <WrongQuestionsWorkbenchContent studentId={student.id} />
        </Suspense>
      ) : (
        <Suspense
          key={JSON.stringify(parsed.data)}
          fallback={
            <div
              aria-label="正在加载错题本"
              className="space-y-3"
              role="status"
            >
              <div className="h-20 animate-pulse rounded-2xl border border-slate-900/[0.08] bg-white p-4" />
              <div className="h-28 animate-pulse rounded-2xl border border-slate-900/[0.08] bg-white p-4" />
              <div className="h-28 animate-pulse rounded-2xl border border-slate-900/[0.08] bg-white p-4" />
            </div>
          }
        >
          <WrongQuestionsContent
            studentId={student.id}
            query={parsed.data}
            analysisReturn={analysisReturn}
            returnTo={`/student/wrong-questions?${new URLSearchParams(Object.entries(raw).filter(([, value]) => value !== undefined) as [string, string][])}`}
          />
        </Suspense>
      )}
    </section>
  );
}

async function WrongQuestionsWorkbenchContent({
  studentId,
}: {
  studentId: string;
}) {
  const data = await getStudentWrongQuestionWorkbench(studentId);
  return <StudentQuestionBankWorkbench data={data} />;
}

async function WrongQuestionsContent({
  studentId,
  query,
  returnTo,
  analysisReturn,
}: {
  studentId: string;
  query: WrongQuestionListQuery;
  returnTo: string;
  analysisReturn?: string;
}) {
  let result: Awaited<ReturnType<typeof listWrongQuestions>>;
  let chapters: Awaited<ReturnType<typeof listReviewChapters>>;
  try {
    [result, chapters] = await Promise.all([
      listWrongQuestions(studentId, query),
      listReviewChapters(studentId, query.courseId),
    ]);
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }

  return (
    <>
      <WrongQuestionFilters
        counts={result.summary}
        origin={returnTo}
        total={result.pagination.total}
        filterOptions={result.filterOptions}
        analysisReturn={analysisReturn}
        chapters={chapters}
        query={query}
      />
      <WrongQuestionList
        studentId={studentId}
        eligibleIds={result.eligibleIds}
        total={result.pagination.total}
        key={returnTo}
        query={query}
        returnTo={returnTo}
        hasFilters={hasActiveFilters(query)}
        items={result.items}
      />
      <WrongQuestionPagination
        origin={returnTo}
        query={query}
        analysisReturn={analysisReturn}
        total={result.pagination.total}
        totalPages={result.pagination.totalPages}
      />
    </>
  );
}
