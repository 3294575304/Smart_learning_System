import { Role } from "@prisma/client";
import { FileUp, Plus, Sparkles } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/dashboard/page-header";
import { PageIndex } from "@/components/dashboard/page-index";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { QuestionFilters } from "@/components/questions/question-filters";
import { QuestionListWorkspace } from "@/components/questions/question-list-workspace";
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

function pageHref(
  query: QuestionListQuery,
  page: number,
  rawParams?: Record<string, string | string[] | undefined>,
): string {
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
  if (rawParams) {
    for (const key of ["from", "fromCourseId", "fromClassroomId"] as const) {
      const value = rawParams[key];
      if (typeof value === "string" && value.trim()) {
        params.set(key, value);
      }
    }
  }
  return `/teacher/questions?${params.toString()}`;
}

export default async function QuestionsPage({
  searchParams,
}: QuestionsPageProps) {
  const teacher = await requirePageRole(Role.TEACHER);
  const rawParams = await searchParams;
  const archivedNotice = rawParams.archived === "1";
  const returnOrigin = resolveTeacherReturnOrigin(rawParams);
  const params = firstValues(rawParams);
  // A course already identifies its question category, including in older links.
  if (params.courseId) delete params.categoryId;
  const parsed = questionListQuerySchema.safeParse(params);
  const query = parsed.success
    ? parsed.data
    : questionListQuerySchema.parse({});
  const [questions, courseOptions, categories] = await Promise.all([
    listTeacherQuestions(teacher.id, query),
    listTeacherQuestionCourseOptions(teacher.id, query.courseId),
    query.categoryId
      ? listTeacherQuestionCategoryOptions(teacher.id)
      : Promise.resolve([]),
  ]);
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
    ? (courseOptions.find((course) =>
        course.courseIds.some((id) => id === query.courseId),
      ) ?? null)
    : null;
  const selectedCategoryOption = query.categoryId
    ? (categories.find((category) => category.id === query.categoryId) ?? null)
    : null;
  const scopeLabel = !hasFacetFilters
    ? (selectedCourseOption?.name ?? selectedCategoryOption?.name ?? null)
    : null;
  const showFilters = hasFilters || questions.pagination.total > 0;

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
        description="教师共同维护的课程题库。可按课程、题型、课程目标、知识点和状态筛选，也可搜索标签。"
        title="题库管理"
      />
      {showFilters ? (
        <QuestionFilters
          courses={courseOptions}
          legacyScopeLabel={selectedCategoryOption?.name}
          query={query}
          typeCounts={questions.typeCounts}
        />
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
          hrefForPage={(page) => pageHref(query, page, rawParams)}
          page={questions.pagination.page}
          totalPages={questions.pagination.totalPages}
        />
      ) : null}
    </section>
  );
}
