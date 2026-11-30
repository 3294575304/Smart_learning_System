import { Role } from "@prisma/client";
import {
  ChevronLeft,
  ChevronRight,
  FileUp,
  Plus,
  Sparkles,
} from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/dashboard/page-header";
import { QuestionFilters } from "@/components/questions/question-filters";
import { QuestionList } from "@/components/questions/question-list";
import { QuestionObjectiveAppend } from "@/components/questions/question-objective-append";
import { QuestionObjectiveBatch } from "@/components/questions/question-objective-batch";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  questionListQuerySchema,
  type QuestionListQuery,
} from "@/services/questions/schemas";
import {
  listTeacherQuestionCategoryOptions,
  listTeacherQuestionCourseOptions,
  listTeacherQuestions,
} from "@/services/questions/service";

interface QuestionsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValues(values: Record<string, string | string[] | undefined>) {
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) =>
      typeof value === "string" ? [[key, value]] : [],
    ),
  );
}

function pageHref(query: QuestionListQuery, page: number): string {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(query.pageSize),
  });
  if (query.keyword) params.set("keyword", query.keyword);
  if (query.type) params.set("type", query.type);
  if (query.defaultObjectiveKind)
    params.set("defaultObjectiveKind", query.defaultObjectiveKind);
  if (query.objectiveCode) params.set("objectiveCode", query.objectiveCode);
  if (query.knowledgePointId)
    params.set("knowledgePointId", query.knowledgePointId);
  if (query.courseId) params.set("courseId", query.courseId);
  if (query.categoryId) params.set("categoryId", query.categoryId);
  if (query.courseConceptId)
    params.set("courseConceptId", query.courseConceptId);
  return `/teacher/questions?${params.toString()}`;
}

function visiblePageNumbers(currentPage: number, totalPages: number) {
  const current = Math.min(Math.max(currentPage, 1), totalPages);
  const pages = new Set([1, totalPages]);
  for (
    let page = Math.max(1, current - 1);
    page <= Math.min(totalPages, current + 1);
    page += 1
  ) {
    pages.add(page);
  }
  return [...pages].sort((left, right) => left - right);
}

export default async function QuestionsPage({
  searchParams,
}: QuestionsPageProps) {
  const teacher = await requirePageRole(Role.TEACHER);
  const parsed = questionListQuerySchema.safeParse(
    firstValues(await searchParams),
  );
  const query = parsed.success
    ? parsed.data
    : questionListQuerySchema.parse({});
  const [questions, courseOptions, categories] = await Promise.all([
    listTeacherQuestions(teacher.id, query),
    listTeacherQuestionCourseOptions(teacher.id),
    listTeacherQuestionCategoryOptions(teacher.id),
  ]);
  const batchCandidates = questions.items.filter(
    (item) => item.canReclassifyCourseObjective,
  );
  const hasFilters = Boolean(
    query.keyword ||
    query.categoryId ||
    query.type ||
    query.courseId ||
    query.knowledgePointId ||
    query.courseConceptId ||
    query.defaultObjectiveKind ||
    query.objectiveCode,
  );
  const showFilters = hasFilters || questions.pagination.total > 0;

  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              className="flex items-center gap-2 rounded-md border bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              href="/teacher/questions/import"
            >
              <FileUp className="h-4 w-4" />
              批量导入
            </Link>
            <Link
              className="flex items-center gap-2 rounded-md border border-violet-200 bg-violet-50 px-4 py-2 text-sm font-medium text-violet-800 transition hover:bg-violet-100"
              href="/teacher/questions/ai"
            >
              <Sparkles className="h-4 w-4" />
              AI 出题
            </Link>
            <Link
              className="tt-btn-cta flex items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-800"
              href="/teacher/questions/new"
            >
              <Plus className="h-4 w-4" />
              创建题目
            </Link>
          </div>
        }
        description="教师共同维护的课程题库。可按课程目标、知识点、题型和标签筛选。"
        title="题库管理"
      />
      {showFilters ? (
        <>
          <QuestionFilters
            key={JSON.stringify(query)}
            categories={categories}
            courses={courseOptions}
            query={query}
          />
          <div className="flex items-center justify-between text-sm text-gray-500">
            <span>共 {questions.pagination.total} 道题</span>
            <span aria-live="polite">
              第 {questions.pagination.page} /{" "}
              {Math.max(questions.pagination.totalPages, 1)} 页
            </span>
          </div>
        </>
      ) : null}
      {query.courseId &&
        questions.objectiveScope &&
        questions.items.length > 0 && (
          <QuestionObjectiveAppend
            key={JSON.stringify([
              query,
              questions.objectiveScope.syllabusStructureId,
            ])}
            courseId={query.courseId}
            scope={questions.objectiveScope}
            candidates={questions.items.map(
              ({ id, title, courseObjectives }) => ({
                id,
                title,
                codes: courseObjectives?.map(({ code }) => code) ?? [],
              }),
            )}
          />
        )}
      {query.courseId && batchCandidates.length > 0 && (
        <QuestionObjectiveBatch
          key={JSON.stringify(query)}
          courseId={query.courseId}
          candidates={batchCandidates.map(({ id, title }) => ({ id, title }))}
        />
      )}
      <QuestionList
        items={questions.items}
        courseId={query.courseId}
        hasFilters={hasFilters}
      />
      {questions.pagination.totalPages > 1 ? (
        <nav
          aria-label="题库分页"
          className="flex flex-wrap items-center justify-center gap-1.5"
        >
          {questions.pagination.page > 1 ? (
            <Link
              aria-label="上一页"
              className="inline-flex size-9 items-center justify-center rounded-md border bg-white text-gray-700 transition hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              href={pageHref(query, questions.pagination.page - 1)}
              title="上一页"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </Link>
          ) : null}
          {visiblePageNumbers(
            questions.pagination.page,
            questions.pagination.totalPages,
          ).map((page, index, pages) => {
            const previousPage = pages[index - 1];
            const hasGap =
              previousPage !== undefined && page - previousPage > 1;
            return (
              <span className="contents" key={page}>
                {hasGap ? (
                  <span
                    aria-hidden="true"
                    className="inline-flex size-9 items-center justify-center text-sm text-gray-400"
                  >
                    …
                  </span>
                ) : null}
                <Link
                  aria-current={
                    page === questions.pagination.page ? "page" : undefined
                  }
                  aria-label={`第 ${page} 页`}
                  className={`inline-flex size-9 items-center justify-center rounded-md border text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none ${
                    page === questions.pagination.page
                      ? "border-sky-600 bg-sky-700 text-white"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                  }`}
                  href={pageHref(query, page)}
                >
                  {page}
                </Link>
              </span>
            );
          })}
          {questions.pagination.page < questions.pagination.totalPages ? (
            <Link
              aria-label="下一页"
              className="inline-flex size-9 items-center justify-center rounded-md border bg-white text-gray-700 transition hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
              href={pageHref(query, questions.pagination.page + 1)}
              title="下一页"
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </Link>
          ) : null}
        </nav>
      ) : null}
    </section>
  );
}
