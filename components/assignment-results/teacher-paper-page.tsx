import { TeacherPaperQuestionList } from "./teacher-paper-question-list";
import {
  QuestionReviewContent,
  questionReviewAnswerLabels,
} from "@/components/questions/question-review-content";
import { AssessmentWorkspaceHeader } from "@/components/assignments/assessment-workspace-header";
import { buildAssessmentWorkspaceHeaderProps } from "@/components/assignments/assessment-header-model";
import { CategoryCorrection } from "@/components/assignments/category-correction";
import { HistoricalAssignmentCopy } from "@/components/assignments/historical-assignment-copy";
import {
  canCopyHistoricalAssignment,
  getAssignmentCopyTargets,
} from "@/services/assignments/creation-context";
import { AssignmentMakeupControls } from "@/components/assignments/makeup-controls";
import { getAssignmentMakeupManagement } from "@/services/assignments/makeup-service";
import { Role } from "@prisma/client";
import { ClipboardList, Pencil } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherAssignmentNav } from "@/components/assignments/teacher-assignment-nav";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { assignmentIdSchema } from "@/services/assignments/schemas";
import { getTeacherExamHeader } from "@/services/exams/analysis";
import { examTypeLabel } from "@/services/exams/exam-types";
import { examListContext } from "@/services/exams/classroom-navigation";
import { resolveTeacherAssessmentPage } from "@/services/exams/classroom-page-scope";
import { getTeacherAssignmentOverview } from "@/services/assignments/teacher-overview";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";

export default async function TeacherAssignmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ assignmentId: string; examId?: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const route = await params;
  const id = assignmentIdSchema.safeParse(route.assignmentId);
  if (!id.success) notFound();
  await resolveTeacherAssessmentPage(teacher.id, id.data, route.examId);
  try {
    const { assignment, examSessionId, questions } =
      await getTeacherAssignmentOverview(teacher.id, id.data);
    const listContext = examSessionId
      ? examListContext((await searchParams).examList)
      : "";
    const [exam, makeup, copyTargets] = await Promise.all([
      examSessionId ? getTeacherExamHeader(teacher.id, examSessionId) : null,
      examSessionId ? null : getAssignmentMakeupManagement(teacher.id, id.data),
      !examSessionId && canCopyHistoricalAssignment(assignment)
        ? getAssignmentCopyTargets(
            teacher.id,
            assignment.classroom.id,
            !assignment.submissionTask && assignment.questions.length > 0,
            Boolean(assignment.submissionTask?.resourceFileIds?.length),
          )
        : [],
    ]);
    const headerProps = buildAssessmentWorkspaceHeaderProps({
      summary: {
        assignmentId: assignment.id,
        title: assignment.title,
        status: assignment.status,
        category: assignment.category ?? null,
        totalPoints: assignment.totalPoints,
        isSubmissionTask: Boolean(assignment.submissionTask),
        questionCount: questions.length,
        publishedAt: assignment.publishedAt,
        dueAt: assignment.dueAt,
        allowResubmission: assignment.allowResubmission,
        classroomId: assignment.classroom.id,
        classroomName: assignment.classroom.name,
        classroomStatus: assignment.classroom.status,
        examSessionId,
        exam,
      },
      activeTab: "content",
      listContext,
    });

    const showDescription =
      Boolean(assignment.description) &&
      (!exam || assignment.description?.trim() !== examTypeLabel(exam.type));
    const showCategoryReview =
      !examSessionId &&
      assignment.categoryNeedsReview &&
      !["ARCHIVED", "REVOKED"].includes(assignment.status);
    const showRevokedNotice = assignment.status === "REVOKED";
    const canEditDraft =
      !examSessionId &&
      assignment.status === "DRAFT" &&
      assignment.classroom.status === "ACTIVE";
    const showMakeupControls =
      !examSessionId && !showRevokedNotice && Boolean(makeup);
    const hasContentActions = copyTargets.length > 0 || canEditDraft;
    const hasContentOverviewPanel =
      showDescription ||
      showCategoryReview ||
      showRevokedNotice ||
      hasContentActions ||
      showMakeupControls;

    const navHint =
      assignment.status === "DRAFT"
        ? assignment.classroom.status === "ACTIVE"
          ? "当前为草稿内容，可通过编辑草稿调整。"
          : "结课前保留的草稿内容，当前只读。"
        : examSessionId
          ? "考试发布时已冻结试卷快照；学生答卷请进入“答卷与批改”。"
          : "发布时已冻结快照，题库后续修改不影响本次作业。";

    const questionCards = questions.map(({ id, order, type, ...question }) => ({
      id,
      order,
      type,
      points: question.points,
      content: (
        <article
          key={id}
          className="bg-card rounded-xl border border-slate-200 p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <span className="inline-flex shrink-0 items-center rounded-md border border-sky-200/80 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800 tabular-nums">
                第 {order} 题
              </span>
              <span className="inline-flex shrink-0 items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-600">
                {QUESTION_TYPE_LABELS[type]}
              </span>
              <h2
                className="min-w-0 font-semibold [overflow-wrap:anywhere] whitespace-pre-wrap text-slate-900"
                title={question.title}
              >
                {question.title}
              </h2>
            </div>
            <span className="shrink-0 rounded-md border border-sky-200/80 bg-sky-50/75 px-2.5 py-0.5 text-xs font-semibold text-sky-800 tabular-nums">
              {question.points} 分
            </span>
          </div>
          <div className="mt-4 min-w-0 border-t border-slate-100 pt-4">
            <QuestionReviewContent
              heading="h3"
              content={question.content}
              options={question.options}
              explanation={question.explanation}
              answer={
                question.options.some((option) => option.isCorrect)
                  ? undefined
                  : {
                      label: questionReviewAnswerLabels[type],
                      value: question.correctAnswer,
                    }
              }
            />
          </div>
        </article>
      ),
    }));
    return (
      <section className="w-full min-w-0 space-y-5">
        <AssessmentWorkspaceHeader {...headerProps} />
        <TeacherAssignmentNav
          assignmentId={assignment.id}
          active="content"
          examSessionId={examSessionId}
          classroomId={assignment.classroom.id}
          listContext={listContext}
          hint={navHint}
        />
        {hasContentOverviewPanel ? (
          <section
            aria-label={examSessionId ? "试卷说明" : "作业说明与管理"}
            className="bg-card space-y-3.5 rounded-xl border border-slate-200 px-5 py-4"
          >
            {showDescription ? (
              <p className="text-sm leading-6 break-words whitespace-pre-wrap text-slate-700">
                {assignment.description}
              </p>
            ) : null}
            {showCategoryReview ? (
              <CategoryCorrection
                id={assignment.id}
                category={assignment.category ?? "PRACTICE"}
              />
            ) : null}
            {showRevokedNotice ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                作业已撤销。原题、作答和评分仅供查看，本次作业不计入应交统计。
              </p>
            ) : null}
            {hasContentActions ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs leading-5 text-slate-500">
                  {canEditDraft
                    ? "草稿阶段可继续调整题目、分值与发布时间。"
                    : "可将本次作业的题序、分值与可用附件复制到其他班级或新草稿中复用。"}
                </p>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {copyTargets.length > 0 ? (
                    <HistoricalAssignmentCopy
                      assignmentId={assignment.id}
                      sourceClassroomId={assignment.classroom.id}
                      targets={copyTargets}
                    />
                  ) : null}
                  {canEditDraft ? (
                    <Link
                      className="tt-btn-line"
                      href={`/teacher/assignments/${assignment.id}/edit`}
                    >
                      <Pencil aria-hidden="true" className="size-3.5" />
                      编辑草稿
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}
            {showMakeupControls && makeup ? (
              <div
                className={
                  showDescription || showCategoryReview || hasContentActions
                    ? "border-t border-slate-100 pt-3.5"
                    : undefined
                }
              >
                <AssignmentMakeupControls data={makeup} embedded />
              </div>
            ) : null}
          </section>
        ) : null}
        {assignment.submissionTask ? (
          <section className="bg-card space-y-4 rounded-xl border border-slate-200 p-5">
            <h2 className="font-semibold text-slate-900">任务要求</h2>
            <p className="text-sm leading-7 break-words whitespace-pre-wrap text-slate-700">
              {assignment.submissionTask.prompt}
            </p>
            {assignment.resourceFiles?.length ? (
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 p-3.5">
                <h3 className="mb-2 text-sm font-medium text-slate-800">
                  教师任务附件
                </h3>
                <ul className="space-y-2">
                  {assignment.resourceFiles.map((file) => (
                    <li key={file.id}>
                      <a
                        className="text-sm break-all text-sky-700 hover:underline"
                        href={`/api/assignments/${assignment.id}/resources/${file.id}`}
                      >
                        {file.name}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <details className="rounded-lg border border-slate-200 bg-slate-50/40 p-3.5">
              <summary className="cursor-pointer text-sm font-medium text-slate-800">
                评分参考（仅教师可见）
              </summary>
              <p className="mt-3 text-sm leading-6 break-words whitespace-pre-wrap text-slate-700">
                {assignment.submissionTask.referenceAnswer || "未填写评分参考"}
              </p>
            </details>
          </section>
        ) : questions.length ? (
          // 题目型作业统一走带答题卡的列表：课程实验与考试场次此前直接平铺，
          // 缺了题号导航，这里按同一套交互补齐。
          <TeacherPaperQuestionList questions={questionCards} />
        ) : (
          <EmptyState
            compact
            action={
              !examSessionId && assignment.classroom.status === "ACTIVE" ? (
                <Link
                  className="tt-btn"
                  href={`/teacher/assignments/${assignment.id}/edit`}
                >
                  编辑草稿
                </Link>
              ) : undefined
            }
            description="请先在草稿中添加题目或任务要求后再发布给教学班。"
            icon={ClipboardList}
            title="当前草稿尚未添加题目"
          />
        )}
      </section>
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
