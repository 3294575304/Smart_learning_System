import { Role } from "@prisma/client";
import { FileUp, Plus, Sparkles } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { QuestionBankBrowser } from "@/components/questions/question-bank-browser";
import { QuestionBankWorkbench } from "@/components/questions/question-bank-workbench";
import { requirePageRole } from "@/services/auth/page-authorization";
import { questionListQuerySchema } from "@/services/questions/schemas";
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
  const returnOriginParams: Record<string, string> = {};
  for (const key of [
    "from",
    "fromCourseId",
    "fromClassroomId",
    "fromKeyword",
    "fromStatus",
    "fromTerm",
    "section",
    "analyticsTab",
  ] as const) {
    const value = rawParams[key];
    if (typeof value === "string" && value.trim()) {
      returnOriginParams[key] = value;
    }
  }
  const showQuestionList =
    rawParams.view === "workbench"
      ? false
      : rawParams.view === "manage" ||
        archivedNotice ||
        Object.keys(params).some(
          (key) =>
            key !== "from" &&
            key !== "fromCourseId" &&
            key !== "fromClassroomId" &&
            key !== "fromKeyword" &&
            key !== "fromStatus" &&
            key !== "fromTerm" &&
            key !== "view" &&
            key !== "archived",
        );
  const [questions, courseOptions, categories] = await Promise.all([
    listTeacherQuestions(teacher.id, query, !showQuestionList),
    listTeacherQuestionCourseOptions(teacher.id, query.courseId),
    showQuestionList && query.categoryId
      ? listTeacherQuestionCategoryOptions(teacher.id)
      : Promise.resolve([]),
  ]);
  if (!showQuestionList) {
    return (
      <section className="w-full min-w-0 space-y-5">
        <PageHeader
          title="题库管理"
          description="按课程查看题库规模、题型分布与课程目标覆盖，点击卡片直接进入对应题目列表。"
          actions={
            returnOrigin ? (
              <TeacherBackLink href={returnOrigin.href}>
                {returnOrigin.label}
              </TeacherBackLink>
            ) : undefined
          }
        />
        <QuestionBankWorkbench
          key={query.courseId ?? "all"}
          courses={courseOptions.map((c) => ({
            id: c.id,
            name: c.name,
            term: c.term,
          }))}
          result={questions}
          returnOriginParams={returnOriginParams}
          selectedCourseId={query.courseId ?? ""}
        />
      </section>
    );
  }
  const selectedCategoryOption = query.categoryId
    ? (categories.find((category) => category.id === query.categoryId) ?? null)
    : null;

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
            <TeacherBackLink
              href={
                returnOrigin?.href ??
                (query.courseId
                  ? "/teacher/questions?view=workbench&courseId=" +
                    encodeURIComponent(query.courseId)
                  : "/teacher/questions?view=workbench")
              }
              reloadDocument={!returnOrigin}
            >
              {returnOrigin?.label ?? "返回题库工作台"}
            </TeacherBackLink>
          </div>
        }
        description="教师共同维护的课程题库。可按课程、题型、课程目标、知识点和状态筛选，也可搜索标签。"
        title="创建 / 编辑题目"
      />
      <QuestionBankBrowser
        initialResult={questions}
        initialQuery={query}
        courses={courseOptions}
        legacyScopeLabel={selectedCategoryOption?.name}
        returnOriginParams={returnOriginParams}
      />
    </section>
  );
}
