import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import { BatchMappingPanel } from "@/components/question-mapping/batch-mapping-panel";
import {
  resolveTeacherReturnOrigin,
  withTeacherReturnOrigin,
} from "@/lib/teacher-return-origin";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseQuestionMappingPathSchema } from "@/services/question-mapping/schemas";
import {
  getLatestActiveQuestionMappingBatch,
  listUnboundTeacherQuestions,
} from "@/services/question-mapping/service";

type Props = {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function QuestionMappingPage({
  params,
  searchParams,
}: Props) {
  const teacher = await requirePageRole(Role.TEACHER);
  const path = courseQuestionMappingPathSchema.safeParse(await params);
  if (!path.success) notFound();
  const courseId = path.data.courseId;
  const rawQuery = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  const fromKnowledgeGraph = rawQuery.from === "knowledge-graph";
  const backHref = fromKnowledgeGraph
    ? `/teacher/courses/${courseId}/knowledge-graph`
    : (returnOrigin?.href ?? `/teacher/courses/${courseId}`);
  const backLabel = fromKnowledgeGraph
    ? "返回知识图谱"
    : (returnOrigin?.label ?? "返回课程");
  try {
    const [result, latestBatch] = await Promise.all([
      listUnboundTeacherQuestions(teacher.id, path.data.courseId),
      getLatestActiveQuestionMappingBatch(teacher.id, path.data.courseId),
    ]);
    if (!result.ready) {
      return (
        <section className="w-full min-w-0 space-y-5">
          <PageHeader
            actions={
              <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>
            }
            description="这门课程尚未发布正式知识图谱，暂时无法将题目关联到课程知识点。"
            title={`${result.course.name} · 题目知识点映射`}
          />
          <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-5">
              <h2 className="font-semibold text-amber-950">请先完成课程准备</h2>
              <ol className="mt-3 list-inside list-decimal space-y-2 text-sm text-amber-950">
                <li>上传教学大纲，审核解析结果并发布正式大纲。</li>
                <li>基于正式大纲生成知识图谱，审核后发布正式版本。</li>
                <li>返回此页面，选择题目并确认知识点关联。</li>
              </ol>
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                className="tt-btn"
                href={withTeacherReturnOrigin(
                  `/teacher/courses/${courseId}/knowledge-graph`,
                  {
                    type: "course-subpage",
                    courseId,
                    subpage: "question-mapping",
                  },
                )}
              >
                前往知识图谱
              </Link>
              <Link
                className="tt-btn-line"
                href={withTeacherReturnOrigin(
                  `/teacher/courses/${courseId}/syllabus`,
                  {
                    type: "course-subpage",
                    courseId,
                    subpage: "question-mapping",
                  },
                )}
              >
                查看教学大纲
              </Link>
            </div>
          </div>
        </section>
      );
    }
    return (
      <section className="w-full min-w-0 space-y-5">
        <PageHeader
          actions={
            <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>
          }
          description="为未绑定题目匹配课程知识点。逐题选择“仅关联最合适的”或“关联所有匹配项”，预览后由教师确认；已有人工绑定不会被覆盖。"
          title={`${result.course.name} · 一键关联绑定题目`}
        />
        <CourseFeatureGuide
          courseId={courseId}
          featureKey="question-mapping"
          title="题目关联"
          autoShow={!latestBatch}
          steps={[
            {
              title: "筛选并勾选尚未绑定知识点的题目",
              description:
                "可按关键词或题型筛选未绑题列表，勾选本批需要智能关联的题目。",
              targetSelector: '[data-guide-target="mapping-filter"]',
            },
            {
              title: "发起 AI 候选知识点匹配",
              description:
                "点击「生成全章节 AI 候选」后，后台任务会自动为所选题目推荐最匹配的正式知识点。",
              targetSelector: '[data-guide-target="mapping-generate"]',
            },
            {
              title: "逐题核对并确认正式绑定",
              description:
                "候选就绪后可调整主/次知识点并一键确认，确认后的关联才会进入课程画像与推荐。",
              targetSelector: '[data-guide-target="mapping-select"]',
            },
          ]}
        />
        <BatchMappingPanel
          courseId={path.data.courseId}
          totalQuestions={result.total}
          questionLimit={result.limit}
          catalog={result.catalog}
          initialBatch={latestBatch}
        />
      </section>
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
