import { AssessmentWorkspaceHeader } from "@/components/assignments/assessment-workspace-header";
import { buildAssessmentWorkspaceHeaderProps } from "@/components/assignments/assessment-header-model";
import { AssignmentStateRefresh } from "@/components/assignments/state-refresh";
import { personalWorkHref } from "@/services/assignments/personal-work-navigation";
import { getAssignmentPublicationState } from "@/services/assignments/manual-grading";
import {
  getTeacherAssessmentHeaderSummary,
  type TeacherAssessmentHeaderSummary,
} from "@/services/assignments/workspace-header";
import { TeacherAssignmentNav } from "@/components/assignments/teacher-assignment-nav";
import { EmptyState } from "@/components/dashboard/empty-state";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { Role, SubmissionStatus } from "@prisma/client";
import { ClipboardCheck, ClipboardList, Eye } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { FeedbackLink } from "@/components/dashboard/feedback-link";
import { PageIndex } from "@/components/dashboard/page-index";
import { PublishResultsButton } from "@/components/assignment-results/publish-results-button";
import { requirePageRole } from "@/services/auth/page-authorization";
import { resolveTeacherAssessmentPage } from "@/services/exams/classroom-page-scope";
import {
  examListContext,
  examMonitorHref,
  examWorkspaceHref,
  teacherAssessmentHref,
} from "@/services/exams/classroom-navigation";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { listTeacherAssignmentSubmissions } from "@/services/assignments/manual-grading";
import {
  assignmentIdSchema,
  teacherSubmissionListQuerySchema,
  type TeacherSubmissionListQuery,
} from "@/services/assignments/schemas";

interface Props {
  params: Promise<{ assignmentId: string; examId?: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const filters: Array<{
  label: string;
  status: TeacherSubmissionListQuery["status"];
}> = [
  { label: "全部", status: undefined },
  { label: "待批改", status: SubmissionStatus.PENDING_REVIEW },
  { label: "已批改", status: SubmissionStatus.GRADED },
];

function submissionStatusTone(status: SubmissionStatus): StatusTone {
  if (status === SubmissionStatus.PENDING_REVIEW) return "warning";
  if (
    status === SubmissionStatus.GRADED ||
    status === SubmissionStatus.PUBLISHED
  )
    return "success";
  return "neutral";
}

function pageHref(
  base: string,
  query: TeacherSubmissionListQuery,
  page: number,
  listContext?: string,
): string {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(query.pageSize),
  });
  if (query.status) params.set("status", query.status);
  return examWorkspaceHref(`${base}/submissions?${params}`, listContext);
}

export default function TeacherSubmissionsPage(props: Props) {
  return <TeacherSubmissionsContent {...props} />;
}

export async function TeacherSubmissionsContent({
  params,
  searchParams,
  examReviewHeader,
}: Props & { examReviewHeader?: TeacherAssessmentHeaderSummary }) {
  const teacher = await requirePageRole(Role.TEACHER);
  const route = await params;
  const assignmentId = assignmentIdSchema.safeParse(route.assignmentId);
  if (!assignmentId.success) notFound();
  const raw = await searchParams;
  const query = teacherSubmissionListQuerySchema.safeParse({
    page: typeof raw.page === "string" ? raw.page : undefined,
    pageSize: typeof raw.pageSize === "string" ? raw.pageSize : undefined,
    status: typeof raw.status === "string" ? raw.status : undefined,
  });
  if (!query.success) notFound();
  const examSessionId = examReviewHeader
    ? examReviewHeader.examSessionId
    : await resolveTeacherAssessmentPage(
        teacher.id,
        assignmentId.data,
        route.examId,
        "/submissions",
        raw,
      );
  const base = teacherAssessmentHref(assignmentId.data, examSessionId);
  const listContext = examSessionId ? examListContext(raw.examList) : "";
  if (query.data.status === SubmissionStatus.PUBLISHED) {
    redirect(
      pageHref(
        base,
        { ...query.data, status: SubmissionStatus.GRADED },
        query.data.page,
        listContext,
      ),
    );
  }

  try {
    const [result, headerSummary, publication] = await Promise.all([
      listTeacherAssignmentSubmissions(
        teacher.id,
        assignmentId.data,
        query.data,
      ),
      examReviewHeader ??
        getTeacherAssessmentHeaderSummary(
          teacher.id,
          assignmentId.data,
          examSessionId,
        ),
      examSessionId
        ? null
        : getAssignmentPublicationState(teacher.id, assignmentId.data),
    ]);
    if (query.data.page !== result.pagination.page) {
      redirect(pageHref(base, query.data, result.pagination.page, listContext));
    }
    const headerProps = buildAssessmentWorkspaceHeaderProps({
      summary: headerSummary,
      activeTab: "submissions",
      listContext,
    });
    return (
      <section className="w-full min-w-0 space-y-5">
        {examReviewHeader ? null : (
          <AssignmentStateRefresh renderedAt={Date.now()} />
        )}
        <AssessmentWorkspaceHeader {...headerProps} />

        <TeacherAssignmentNav
          assignmentId={assignmentId.data}
          active="submissions"
          examSessionId={examSessionId}
          classroomId={result.assignment.classroomId}
          listContext={listContext}
          localExamReview={Boolean(examReviewHeader)}
          hint={`已交 ${result.totalSubmitted} 份有效作答。`}
        />
        {publication && result.totalSubmitted > 0 ? (
          <PublishResultsButton
            assignmentId={assignmentId.data}
            publication={publication}
            layout="bar"
          />
        ) : null}
        <section className="bg-card overflow-hidden rounded-xl border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/85 bg-slate-50/50 px-5 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-medium text-slate-500">
                提交状态
              </span>
              <nav aria-label="提交状态筛选" className="tt-seg-tabs">
                {filters.map((filter) => {
                  const active = filter.status === query.data.status;
                  const href = pageHref(
                    base,
                    { ...query.data, status: filter.status },
                    1,
                    listContext,
                  );
                  return (
                    <FeedbackLink
                      arrow={false}
                      preserveLabel
                      current={active}
                      className="tt-seg-tab inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                      href={href}
                      key={filter.label}
                      label={filter.label}
                    />
                  );
                })}
              </nav>
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              共 {result.pagination.total} 条记录
            </p>
          </div>

          {result.items.length === 0 ? (
            <div className="p-5">
              <EmptyState
                compact
                action={
                  <Link
                    prefetch={false}
                    className="tt-btn-line"
                    href={
                      result.totalSubmitted > 0
                        ? pageHref(
                            base,
                            { ...query.data, status: undefined },
                            1,
                            listContext,
                          )
                        : examWorkspaceHref(
                            examSessionId
                              ? examMonitorHref(
                                  examSessionId,
                                  result.assignment.classroomId,
                                )
                              : base,
                            listContext,
                          )
                    }
                  >
                    {result.totalSubmitted === 0
                      ? examSessionId
                        ? "查看班级监考"
                        : "查看作业内容"
                      : "查看全部提交"}
                  </Link>
                }
                description={
                  query.data.status === SubmissionStatus.IN_PROGRESS
                    ? "这里保留学生已保存、尚未提交的作答，截止后仍可只读查看。草稿不计入已交数量和成绩。"
                    : result.totalSubmitted === 0
                      ? examSessionId
                        ? "交卷后可在这里查看答卷与批改记录。"
                        : "这里展示学生提交后的作答与批改记录。作业题目和任务要求可在“作业内容”中查看。"
                      : "可切换其他提交状态，或查看全部提交记录。"
                }
                icon={ClipboardList}
                title={
                  query.data.status === SubmissionStatus.IN_PROGRESS
                    ? "暂无未提交草稿"
                    : result.totalSubmitted === 0
                      ? examSessionId
                        ? "学生尚未交卷"
                        : "学生尚未提交作业"
                      : "该状态下暂无提交记录"
                }
              />
            </div>
          ) : (
            <div
              key={query.data.status ?? "ALL"}
              className="ui-panel-enter overflow-x-auto"
            >
              <table className="tt-sticky-table w-full min-w-[760px] text-left text-sm">
                <thead className="text-muted-foreground border-b bg-slate-50/80">
                  <tr>
                    <th className="px-5 py-3 font-medium">学生</th>
                    <th className="px-4 py-3 font-medium">提交时间</th>
                    <th className="px-4 py-3 font-medium">状态</th>
                    <th className="px-4 py-3 font-medium">客观题得分</th>
                    <th className="px-5 py-3 font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((submission) => (
                    <tr
                      className="border-b last:border-0"
                      key={submission.id}
                      id={`submission-${submission.id}`}
                    >
                      <td className="px-5 py-4">
                        <p className="font-medium text-slate-900">
                          {submission.student.displayName}
                        </p>
                        <p className="text-muted-foreground mt-1 text-xs tabular-nums">
                          {submission.student.studentNo ?? "无学号"} · 第{" "}
                          {submission.attemptNumber} 次
                        </p>
                      </td>
                      <td className="px-4 py-4 tabular-nums">
                        {submission.submittedAt?.toLocaleString("zh-CN") ?? "—"}
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge
                          tone={submissionStatusTone(submission.status)}
                        >
                          {submission.displayStatus}
                        </StatusBadge>
                        {submission.gradingBlockedReason ? (
                          <p className="mt-1 max-w-52 text-xs leading-5 text-slate-500">
                            {submission.gradingBlockedReason}
                          </p>
                        ) : submission.status ===
                            SubmissionStatus.PENDING_REVIEW &&
                          !submission.requiresManualReview &&
                          submission.displayStatus === "待批改" ? (
                          <p className="mt-1 text-xs text-slate-500">
                            单题已完成，待结束整份批改
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-semibold text-sky-900 tabular-nums">
                          {submission.objectivePercentage === null
                            ? "—"
                            : `${submission.objectivePercentage.toFixed(2)} / 100`}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {submission.objectiveCount === 0
                            ? "无客观题"
                            : submission.objectiveJudgedCount <
                                submission.objectiveCount
                              ? `已判定 ${submission.objectiveJudgedCount} / ${submission.objectiveCount} 题`
                              : `答对 ${submission.objectiveCorrectCount} / ${submission.objectiveCount} 题`}
                        </p>
                      </td>
                      <td className="px-5 py-4">
                        <Link
                          aria-label={`${!submission.gradingBlockedReason && submission.status === SubmissionStatus.PENDING_REVIEW ? "进入批改" : "查看详情"}：${submission.student.displayName}`}
                          className="tt-btn-line"
                          href={personalWorkHref(
                            assignmentId.data,
                            submission.id,
                            `${pageHref(base, query.data, query.data.page, listContext)}#submission-${submission.id}`,
                            "ALL",
                            examSessionId,
                          )}
                          title={
                            !submission.gradingBlockedReason &&
                            submission.status ===
                              SubmissionStatus.PENDING_REVIEW
                              ? "进入批改"
                              : "查看提交详情"
                          }
                        >
                          {!submission.gradingBlockedReason &&
                          submission.status ===
                            SubmissionStatus.PENDING_REVIEW ? (
                            <ClipboardCheck
                              aria-hidden="true"
                              className="size-4"
                            />
                          ) : (
                            <Eye aria-hidden="true" className="size-4" />
                          )}
                          {!submission.gradingBlockedReason &&
                          submission.status === SubmissionStatus.PENDING_REVIEW
                            ? "进入批改"
                            : "查看详情"}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {result.pagination.totalPages > 1 ? (
          <PageIndex
            ariaLabel="提交分页"
            hrefForPage={(page) =>
              pageHref(base, query.data, page, listContext)
            }
            page={result.pagination.page}
            summary={`第 ${result.pagination.page} / ${result.pagination.totalPages} 页`}
            totalPages={result.pagination.totalPages}
          />
        ) : null}
      </section>
    );
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
