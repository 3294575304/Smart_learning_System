import { resolveGenerationSelection } from "@/services/ai-question-generation/selection";
import { Role } from "@prisma/client";
import { Sparkles } from "lucide-react";
import { notFound } from "next/navigation";

import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { AIQuestionWorkspace } from "@/components/questions/ai-question-workspace";
import { QuestionCreateModeTabs } from "@/components/questions/question-create-mode-tabs";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
} from "@/lib/analytics-origin";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  listGenerationOptions,
  listQuestionGenerationBatches,
} from "@/services/ai-question-generation/service";

export type AIQuestionSearchParams = Record<
  string,
  string | string[] | undefined
> & {
  courseId?: string;
  batchId?: string;
  mode?: string;
  objectiveCode?: string;
  conceptIds?: string;
  from?: string;
  classroomId?: string;
  section?: string;
};

export async function AIQuestionsPage({
  searchParams,
  stage = "requirements",
}: {
  searchParams: Promise<AIQuestionSearchParams>;
  stage?: "requirements" | "review";
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const [options, batches] = await Promise.all([
    listGenerationOptions(teacher.id),
    listQuestionGenerationBatches(teacher.id),
  ]);
  const params = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(params);
  const { courseId, batchId, objectiveCode, conceptIds } = params;
  const initialCourse = options.courses.find(
    (course) => course.id === courseId,
  );
  const initialCourseId = initialCourse?.id;
  if (courseId !== undefined && !initialCourseId) notFound();

  const validConceptIds = new Set(
    initialCourse?.currentPublishedKnowledgeGraphVersion?.nodes.map(
      (node) => node.conceptId,
    ) ?? [],
  );
  const { ids: initialConceptIds, error: selectionError } =
    resolveGenerationSelection(conceptIds, validConceptIds);
  const validObjectiveCodes = new Set(
    initialCourse?.objectives.map((item) => item.code) ?? [],
  );
  const initialObjectiveCodes =
    objectiveCode && validObjectiveCodes.has(objectiveCode.trim())
      ? [objectiveCode.trim()]
      : [];
  const backHref =
    initialCourseId && params.from === "content-coverage"
      ? `/teacher/courses/${initialCourseId}/content-coverage`
      : initialCourseId && isAnalyticsOrigin(params.from)
        ? `/teacher/results?${analyticsSearchParams({
            courseId: initialCourseId,
            section: params.section,
            classroomId: params.classroomId,
          }).toString()}${objectiveCode ? "&obj=" + encodeURIComponent(objectiveCode) : ""}${params.mode === "process" || params.mode === "formal" ? "&mode=" + params.mode : ""}`
        : (returnOrigin?.href ?? "/teacher/questions");
  const backLabel =
    initialCourseId && params.from === "content-coverage"
      ? "返回内容覆盖检查"
      : initialCourseId && isAnalyticsOrigin(params.from)
        ? "返回学情分析"
        : (returnOrigin?.label ?? "返回题库");

  return (
    <section className="w-full min-w-0 space-y-5 pb-10">
      <header className="tt-hero-card tt-hero-ai p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="tt-hero-icon-ai" aria-hidden="true">
              <Sparkles className="size-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="tt-h1">
                  {stage === "review" ? "候选题审核与入库" : "AI 出题要求"}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-xs font-semibold text-violet-700">
                  智能出题工作区
                </span>
              </div>
              <p className="mt-1.5 max-w-3xl text-sm leading-6 text-slate-600">
                根据正式课程内容、题库原题或上传文件生成候选题。逐题核对答案、依据与判题配置，确认后才会加入共享题库。
              </p>
              <p className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-violet-200/70 bg-violet-50/60 px-2.5 py-1 text-xs text-violet-900">
                <span className="font-semibold">AI 生成依据与边界：</span>
                <span>
                  严格限定于当前课程正式知识图谱、教学大纲与指定原题范围；AI
                  结果仅作备课建议，教师拥有最终审核与修改决定权。
                </span>
              </p>
            </div>
          </div>
          <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>
        </div>
      </header>
      {stage === "requirements" ? <QuestionCreateModeTabs active="ai" /> : null}
      {selectionError ? (
        <p
          role="alert"
          className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900"
        >
          {selectionError}
        </p>
      ) : (
        <AIQuestionWorkspace
          key={JSON.stringify([
            stage,
            initialCourseId,
            batchId,
            initialObjectiveCodes,
            initialConceptIds,
          ])}
          options={options}
          initialBatches={batches}
          initialCourseId={initialCourseId}
          initialBatchId={stage === "review" ? batchId : undefined}
          initialConceptIds={initialConceptIds}
          initialObjectiveCodes={initialObjectiveCodes}
          analyticsContext={
            initialCourseId && isAnalyticsOrigin(params.from)
              ? {
                  courseId: initialCourseId,
                  from: params.from,
                  classroomId: params.classroomId,
                  section: params.section,
                }
              : undefined
          }
          stage={stage}
        />
      )}
    </section>
  );
}
