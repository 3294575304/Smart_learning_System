import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { getCoverageQuestionContext } from "@/services/courses/content-coverage";
import { graphConceptQuestionsPathSchema } from "@/services/question-graph-bindings/schemas";

import { QuestionCreateModeTabs } from "@/components/questions/question-create-mode-tabs";
import { QuestionForm } from "@/components/questions/question-form";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  listKnowledgePointOptions,
  listTeacherQuestionCategoryOptions,
} from "@/services/questions/service";

export default async function NewQuestionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const params = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(params);
  const fromCoverage = params.conceptId !== undefined;
  const scope = graphConceptQuestionsPathSchema.safeParse(params);
  if (fromCoverage && !scope.success) notFound();
  const requestedCategoryId =
    typeof params.categoryId === "string" ? params.categoryId : undefined;
  const [knowledgePoints, categories, context] = await Promise.all([
    listKnowledgePointOptions(),
    listTeacherQuestionCategoryOptions(teacher.id),
    scope.success
      ? getCoverageQuestionContext(
          teacher.id,
          scope.data.courseId,
          scope.data.conceptId,
        )
      : null,
  ]);
  if (fromCoverage && !context) notFound();
  const coverageCourseId =
    context && scope.success ? scope.data.courseId : undefined;
  const coverageBinding =
    context && coverageCourseId && scope.success
      ? {
          courseId: coverageCourseId,
          categoryId: context.categoryId,
          nodeCode: context.node.code,
          nodeName: context.node.name,
          conceptId: scope.data.conceptId,
          graphVersionId: context.graphVersionId,
          publishedNodeId: context.publishedNodeId,
        }
      : undefined;
  const defaultCategoryId =
    requestedCategoryId &&
    categories.some((item) => item.id === requestedCategoryId)
      ? requestedCategoryId
      : undefined;

  return (
    <section className="w-full min-w-0 space-y-5 pb-8">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            添加题目
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {context
              ? `${context.courseName} · ${context.node.code} ${context.node.name}。保存后会自动绑定为该知识点的主题目；编程题需先完成判题配置。`
              : "左侧编写题干与答案，右侧设置课程分类并实时预览学生作答效果；支持保存后连续新建。"}
          </p>
        </div>
        <TeacherBackLink
          href={
            coverageCourseId
              ? `/teacher/courses/${coverageCourseId}/content-coverage`
              : (returnOrigin?.href ?? "/teacher/questions")
          }
        >
          {coverageCourseId
            ? "返回内容覆盖检查"
            : (returnOrigin?.label ?? "返回题库")}
        </TeacherBackLink>
      </header>
      {!context ? <QuestionCreateModeTabs active="manual" /> : null}

      <QuestionForm
        categories={categories}
        knowledgePoints={knowledgePoints}
        mode="create"
        coverage={coverageBinding}
        defaultCategoryId={defaultCategoryId}
      />

      {!context ? (
        <p className="rounded-[6px] border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          提示：题目保存后，如需关联到具体课程的正式知识图谱节点，可在题目详情页或编辑页的「知识图谱绑定」区域完成确认。
        </p>
      ) : null}
    </section>
  );
}
