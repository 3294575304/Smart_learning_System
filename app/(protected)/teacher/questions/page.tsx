import { Role } from "@prisma/client";
import { FileUp, Plus, Sparkles } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/dashboard/page-header";
import { PageIndex } from "@/components/dashboard/page-index";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { QuestionFilters } from "@/components/questions/question-filters";
import { QuestionListWorkspace } from "@/components/questions/question-list-workspace";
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
  if (query.status) params.set("status", query.status);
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

export default async function QuestionsPage({
  searchParams,
}: QuestionsPageProps) {
  const teacher = await requirePageRole(Role.TEACHER);
  const rawParams = await searchParams;
  const archivedNotice = rawParams.archived === "1";
  const returnOrigin = resolveTeacherReturnOrigin(rawParams);
  const parsed = questionListQuerySchema.safeParse(firstValues(rawParams));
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
  const hasFacetFilters = Boolean(
    query.keyword ||
    query.type ||
    query.status ||
    query.knowledgePointId ||
    query.courseConceptId ||
    query.defaultObjectiveKind ||
    query.objectiveCode,
  );
  const hasScopeFilters = Boolean(query.courseId || query.categoryId);
  const hasFilters = hasFacetFilters || hasScopeFilters;
  const selectedCourseOption = query.courseId
    ? (courseOptions.find((course) => course.id === query.courseId) ?? null)
    : null;
  const selectedCategoryOption = query.categoryId
    ? (categories.find((category) => category.id === query.categoryId) ?? null)
    : null;
  const scopeLabel = !hasFacetFilters
    ? (selectedCourseOption?.name ?? selectedCategoryOption?.name ?? null)
    : null;
  const showFilters = hasFilters || questions.pagination.total > 0;
  const showObjectiveAppend = Boolean(
    query.courseId && questions.objectiveScope && questions.items.length > 0,
  );
  const showObjectiveBatch = Boolean(
    query.courseId && batchCandidates.length > 0,
  );

  return (
    <section className="w-full min-w-0 space-y-5">
      {archivedNotice ? (
        <p
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800"
        >
          题目已归档，不再参与新作业组卷与练习推荐；历史作业快照不受影响。
        </p>
      ) : null}
      <PageHeader
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="tt-btn-line" href="/teacher/questions/import">
              <FileUp className="h-4 w-4" />
              批量导入
            </Link>
            <Link className="tt-btn-ai" href="/teacher/questions/ai">
              <Sparkles className="h-4 w-4" />
              AI 出题
            </Link>
            <Link className="tt-btn-cta" href="/teacher/questions/new">
              <Plus className="h-4 w-4" />
              创建题目
            </Link>
            {returnOrigin ? (
              <TeacherBackLink href={returnOrigin.href}>
                {returnOrigin.label}
              </TeacherBackLink>
            ) : null}
          </div>
        }
        description="教师共同维护的课程题库。可按课程目标、知识点、题型、状态和标签筛选。"
        title="题库管理"
      />
      {showFilters ? (
        <QuestionFilters
          categories={categories}
          courses={courseOptions}
          query={query}
        />
      ) : null}
      {showObjectiveAppend || showObjectiveBatch ? (
        <div
          className={
            showObjectiveAppend && showObjectiveBatch
              ? "grid gap-3 lg:grid-cols-2"
              : undefined
          }
        >
          {showObjectiveAppend && query.courseId && questions.objectiveScope ? (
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
          ) : null}
          {showObjectiveBatch && query.courseId ? (
            <QuestionObjectiveBatch
              key={JSON.stringify(query)}
              courseId={query.courseId}
              candidates={batchCandidates.map(({ id, title }) => ({
                id,
                title,
              }))}
            />
          ) : null}
        </div>
      ) : null}
      <QuestionListWorkspace
        items={questions.items}
        courseId={query.courseId}
        hasFilters={hasFilters}
        scopeLabel={scopeLabel}
        total={questions.pagination.total}
        page={questions.pagination.page}
        totalPages={questions.pagination.totalPages}
      />
      {questions.pagination.totalPages > 1 ? (
        <PageIndex
          ariaLabel="题库分页"
          hrefForPage={(page) => pageHref(query, page)}
          page={questions.pagination.page}
          totalPages={questions.pagination.totalPages}
        />
      ) : null}
    </section>
  );
}
