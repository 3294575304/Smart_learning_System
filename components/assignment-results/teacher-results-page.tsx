import Link from "next/link";
import { AssessmentWorkspaceHeader } from "@/components/assignments/assessment-workspace-header";
import { buildAssessmentWorkspaceHeaderProps } from "@/components/assignments/assessment-header-model";
import { AssignmentStateRefresh } from "@/components/assignments/state-refresh";
import { personalWorkHref } from "@/services/assignments/personal-work-navigation";
import { safeStudentWorkReturn } from "@/services/assignments/student-query";
import { getAssignmentPublicationState } from "@/services/assignments/manual-grading";
import { hundredPointScore } from "@/services/assignments/presentation";
import {
  getTeacherAssessmentHeaderSummary,
  type TeacherAssessmentHeaderSummary,
} from "@/services/assignments/workspace-header";
import { TeacherAssignmentNav } from "@/components/assignments/teacher-assignment-nav";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role, SubmissionStatus } from "@prisma/client";
import { BarChart3, ClipboardList, Eye, Users } from "lucide-react";
import { notFound, redirect } from "next/navigation";

import { ResultsPagination } from "@/components/assignment-results/pagination";
import { PublishResultsButton } from "@/components/assignment-results/publish-results-button";
import { ScoreDistribution } from "@/components/assignment-results/score-distribution";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { assignmentResultsQuerySchema } from "@/services/assignment-results/schemas";
import {
  assignmentResultStatusLabels,
  getTeacherAssignmentResults,
  getTeacherAssignmentStudentAnswer,
} from "@/services/assignment-results/service";
import { assignmentIdSchema } from "@/services/assignments/schemas";
import { resolveTeacherAssessmentPage } from "@/services/exams/classroom-page-scope";
import {
  examListContext,
  examWorkspaceHref,
  teacherAssessmentHref,
} from "@/services/exams/classroom-navigation";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
} from "@/lib/analytics-origin";

interface ResultsPageProps {
  params: Promise<{ assignmentId: string; examId?: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function singleValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function scoreText(value: number | null, totalPoints: number): string {
  const normalized = hundredPointScore(value, totalPoints);
  return normalized === null ? "—" : `${normalized.toFixed(2)} / 100`;
}

function accuracyText(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(2)}%`;
}

function studentDetailHref(
  assignmentId: string,
  studentId: string,
  submissionId: string | null,
  page: number,
  pageSize: number,
  examId?: string | null,
  listContext?: string,
): string {
  const base = teacherAssessmentHref(assignmentId, examId);
  const back = examWorkspaceHref(
    `${base}/results?page=${page}&pageSize=${pageSize}#student-${studentId}`,
    listContext,
  );
  return submissionId
    ? personalWorkHref(assignmentId, submissionId, back, "ALL", examId)
    : base;
}

export default function AssignmentResultsPage(props: ResultsPageProps) {
  return <TeacherResultsContent {...props} />;
}

export async function TeacherResultsContent({
  params,
  searchParams,
  examReviewHeader,
}: ResultsPageProps & { examReviewHeader?: TeacherAssessmentHeaderSummary }) {
  const teacher = await requirePageRole(Role.TEACHER);
  const rawParams = await params;
  const parsedId = assignmentIdSchema.safeParse(rawParams.assignmentId);
  const rawQuery = await searchParams;
  const parsedQuery = assignmentResultsQuerySchema.safeParse({
    page: singleValue(rawQuery.page),
    pageSize: singleValue(rawQuery.pageSize),
    studentId: singleValue(rawQuery.studentId),
    submissionId: singleValue(rawQuery.submissionId),
    returnTo: singleValue(rawQuery.returnTo),
  });
  if (!parsedId.success || !parsedQuery.success) notFound();
  const analyticsCourseId = singleValue(rawQuery.courseId);
  const analyticsClassroomId = singleValue(rawQuery.classroomId);
  const analyticsSection = singleValue(rawQuery.section);
  // 学情分析的「最近作业与考试」直接跳进成绩页，返回入口要回学情分析而不是作业管理。
  const analyticsBackHref =
    isAnalyticsOrigin(rawQuery.from) && analyticsCourseId
      ? `/teacher/results?${analyticsSearchParams({
          courseId: analyticsCourseId,
          classroomId: analyticsClassroomId,
          section: analyticsSection,
        }).toString()}&tab=task`
      : null;
  const keepOriginParams = (params: URLSearchParams) => {
    if (!analyticsBackHref || !analyticsCourseId) return params;
    params.set("from", "analytics");
    params.set("analyticsTab", "task");
    params.set("courseId", analyticsCourseId);
    if (analyticsClassroomId) params.set("classroomId", analyticsClassroomId);
    if (analyticsSection && analyticsSection !== "ALL")
      params.set("section", analyticsSection);
    return params;
  };
  const examSessionId = examReviewHeader
    ? examReviewHeader.examSessionId
    : await resolveTeacherAssessmentPage(
        teacher.id,
        parsedId.data,
        rawParams.examId,
        "/results",
        rawQuery,
      );
  const base = teacherAssessmentHref(parsedId.data, examSessionId);
  const listContext = examSessionId ? examListContext(rawQuery.examList) : "";

  try {
    if (parsedQuery.data.studentId) {
      const personal = await getTeacherAssignmentStudentAnswer(
        teacher.id,
        parsedId.data,
        parsedQuery.data,
      );
      const returnTo = examSessionId
        ? null
        : safeStudentWorkReturn(
            parsedQuery.data.returnTo,
            parsedQuery.data.studentId,
            personal.assignment.classroom.id,
          );
      const backHref =
        returnTo ??
        examWorkspaceHref(
          `${base}/results?page=${parsedQuery.data.page}&pageSize=${parsedQuery.data.pageSize}`,
          listContext,
        );
      if (personal.detail.selectedSubmission) {
        redirect(
          personalWorkHref(
            parsedId.data,
            personal.detail.selectedSubmission.id,
            backHref,
            "ALL",
            examSessionId,
          ),
        );
      }
      return (
        <section className="w-full min-w-0 space-y-5">
          <AssignmentStateRefresh renderedAt={Date.now()} />
          <PageHeader
            actions={
              <TeacherBackLink href={backHref}>
                {returnTo ? "返回该学生的作业" : "返回班级成绩"}
              </TeacherBackLink>
            }
            description={`${personal.assignment.title} · ${personal.assignment.classroom.name}`}
            title="个人作答详情"
          />
          <EmptyState
            description={
              examSessionId
                ? `${personal.detail.student.displayName}（学号：${personal.detail.student.studentNo ?? "未设置"}）尚未交卷，暂无个人作答。`
                : `${personal.detail.student.displayName}（学号：${personal.detail.student.studentNo ?? "未设置"}）尚未提交该作业，成绩与答题统计暂不计算。`
            }
            icon={ClipboardList}
            title={examSessionId ? "学生尚未交卷" : "学生尚未提交"}
          />
        </section>
      );
    }
    const [results, headerSummary, publication] = await Promise.all([
      getTeacherAssignmentResults(teacher.id, parsedId.data, parsedQuery.data),
      examReviewHeader ??
        getTeacherAssessmentHeaderSummary(
          teacher.id,
          parsedId.data,
          examSessionId,
        ),
      examSessionId
        ? null
        : getAssignmentPublicationState(teacher.id, parsedId.data),
    ]);
    if (parsedQuery.data.page !== results.students.page) {
      redirect(
        examWorkspaceHref(
          `${base}/results?${keepOriginParams(
            new URLSearchParams({
              page: String(results.students.page),
              pageSize: String(parsedQuery.data.pageSize),
            }),
          ).toString()}`,
          listContext,
        ),
      );
    }

    const headerProps = buildAssessmentWorkspaceHeaderProps({
      summary: headerSummary,
      activeTab: "results",
      listContext,
      analyticsBackHref,
    });
    return (
      <section className="w-full min-w-0 space-y-5">
        {examReviewHeader ? null : (
          <AssignmentStateRefresh renderedAt={Date.now()} />
        )}
        <AssessmentWorkspaceHeader {...headerProps} />
        <TeacherAssignmentNav
          localExamReview={Boolean(examReviewHeader)}
          assignmentId={parsedId.data}
          active="results"
          examSessionId={examSessionId}
          classroomId={results.assignment.classroom.id}
          listContext={listContext}
          hint={`基于每名学生最新有效提交；按百分制展示（原始得分÷${results.assignment.totalPoints}×100），原始成绩保留。`}
        />
        {publication ? (
          <PublishResultsButton
            assignmentId={results.assignment.id}
            publication={publication}
            layout="bar"
          />
        ) : null}

        {results.summary.studentCount === 0 ? (
          <EmptyState
            compact
            description="班级加入学生并产生有效提交后，即可自动生成成绩分布与题目正确率。"
            icon={Users}
            title="当前班级暂无在班学生"
          />
        ) : results.summary.submittedCount === 0 ? (
          <EmptyState
            compact
            description="页面下方仍会展示班级名单与未提交状态，待学生交卷后自动更新统计。"
            icon={BarChart3}
            title={examSessionId ? "暂无学生交卷" : "暂无学生提交作业"}
          />
        ) : null}

        {(() => {
          const totalDist = results.distribution.reduce(
            (sum, b) => sum + b.count,
            0,
          );
          const failCount = results.distribution
            .filter((b) => /0[-–]59|不及格|below/iu.test(`${b.key} ${b.label}`))
            .reduce((sum, b) => sum + b.count, 0);
          const passCount = Math.max(0, totalDist - failCount);
          const excellentCount = results.distribution
            .filter((b) => /90/u.test(`${b.key} ${b.label}`))
            .reduce((sum, b) => sum + b.count, 0);
          const passRate =
            totalDist > 0 ? `${((passCount / totalDist) * 100).toFixed(1)}%` : "—";
          const excellentRate =
            totalDist > 0
              ? `${((excellentCount / totalDist) * 100).toFixed(1)}%`
              : "—";
          const highNorm = hundredPointScore(
            results.summary.highestScore,
            results.assignment.totalPoints,
          );
          const lowNorm = hundredPointScore(
            results.summary.lowestScore,
            results.assignment.totalPoints,
          );
          const spread =
            highNorm !== null && lowNorm !== null
              ? (highNorm - lowNorm).toFixed(1)
              : null;
          const submitRate =
            results.summary.studentCount > 0
              ? `${((results.summary.submittedCount / results.summary.studentCount) * 100).toFixed(0)}%`
              : "0%";

          return (
            <dl className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-5">
              <div className="bg-card rounded-xl border border-slate-200 p-4">
                <dt className="text-muted-foreground text-xs">班级平均分</dt>
                <dd className="mt-1.5 text-2xl font-semibold text-sky-800 tabular-nums">
                  {scoreText(
                    results.summary.averageScore,
                    results.assignment.totalPoints,
                  )}
                </dd>
                <p className="text-muted-foreground mt-1.5 text-xs tabular-nums">
                  已完成批改 {results.summary.finalizedCount} 人
                </p>
              </div>
              <div className="bg-card rounded-xl border border-slate-200 p-4">
                <dt className="text-muted-foreground text-xs">
                  及格率（≥60 分）
                </dt>
                <dd className="mt-1.5 text-2xl font-semibold text-emerald-700 tabular-nums">
                  {passRate}
                </dd>
                <p className="text-muted-foreground mt-1.5 text-xs tabular-nums">
                  {totalDist > 0
                    ? `${passCount} / ${totalDist} 人及格 · ${failCount} 人待提升`
                    : "待完成批改后统计"}
                </p>
              </div>
              <div className="bg-card rounded-xl border border-slate-200 p-4">
                <dt className="text-muted-foreground text-xs">
                  优秀率（≥90 分）
                </dt>
                <dd className="mt-1.5 text-2xl font-semibold text-sky-700 tabular-nums">
                  {excellentRate}
                </dd>
                <p className="text-muted-foreground mt-1.5 text-xs tabular-nums">
                  {totalDist > 0
                    ? `${excellentCount} / ${totalDist} 人达到优秀`
                    : "待完成批改后统计"}
                </p>
              </div>
              <div className="bg-card rounded-xl border border-slate-200 p-4">
                <dt className="text-muted-foreground text-xs">
                  最高分 / 最低分
                </dt>
                <dd className="mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">
                  {highNorm === null ? "—" : highNorm.toFixed(0)}
                  <span className="mx-1 text-base font-normal text-slate-400">
                    /
                  </span>
                  {lowNorm === null ? "—" : lowNorm.toFixed(0)}
                </dd>
                <p className="text-muted-foreground mt-1.5 text-xs tabular-nums">
                  {spread !== null ? `首尾极差 ${spread} 分` : "暂无有效成绩"}
                </p>
              </div>
              <div className="bg-card rounded-xl border border-slate-200 p-4">
                <dt className="text-muted-foreground text-xs">
                  提交与批改进度
                </dt>
                <dd className="mt-1.5 text-2xl font-semibold text-emerald-700 tabular-nums">
                  {results.summary.submittedCount}
                  <span className="ml-1 text-sm font-normal text-slate-400">
                    / {results.summary.studentCount}
                  </span>
                </dd>
                <p className="text-muted-foreground mt-1.5 text-xs tabular-nums">
                  提交率 {submitRate} · 未提交{" "}
                  {results.summary.unsubmittedCount} 人
                </p>
              </div>
            </dl>
          );
        })()}

        <div className="grid items-stretch gap-5 lg:grid-cols-2">
          <ScoreDistribution buckets={results.distribution} />
          <section className="bg-card flex flex-col gap-3.5 rounded-xl border border-slate-200 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold text-slate-900">高频错题 TOP 5</h2>
              <span className="text-muted-foreground text-xs">
                按错误人数降序
              </span>
            </div>
            {results.frequentWrongQuestions.length === 0 ? (
              <div className="mt-1">
                <EmptyState
                  compact
                  description="完成批改且出现错误作答后，将按错误人数自动汇总高频错题。"
                  icon={BarChart3}
                  title="暂无已判定的错误答案"
                />
              </div>
            ) : (
              <>
                <ol className="space-y-2.5">
                  {results.frequentWrongQuestions.map((question, index) => {
                    const errorRate =
                      question.accuracy === null
                        ? null
                        : Math.max(0, Math.min(100, 100 - question.accuracy));
                    const isTopThree = index < 3;
                    return (
                      <li
                        className="flex items-center gap-3 rounded-lg border border-slate-200/85 bg-white px-3 py-2.5 transition-colors hover:border-slate-300"
                        key={question.assignmentQuestionId}
                      >
                        <span
                          className={`grid size-6 shrink-0 place-items-center rounded-md text-xs font-bold tabular-nums ${
                            isTopThree
                              ? "border border-rose-200 bg-rose-50 text-rose-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p
                            className="truncate text-sm font-medium text-slate-900"
                            title={`${question.sortOrder}. ${question.title}`}
                          >
                            {question.sortOrder}. {question.title}
                          </p>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-rose-500"
                              style={{ width: `${errorRate ?? 0}%` }}
                            />
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-xs font-semibold text-rose-700">
                            错 {question.wrongCount} 人
                          </p>
                          <p className="text-[11px] text-slate-500">
                            错误率 {accuracyText(errorRate)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                  <span>
                    共汇总 {results.frequentWrongQuestions.length} 道高频错题，建议结合典型错解讲评
                  </span>
                  <Link
                    className="font-semibold text-sky-700 hover:underline"
                    href={examWorkspaceHref(`${base}/submissions`, listContext)}
                  >
                    {examSessionId ? "去答卷与批改讲评 →" : "去提交与批改讲评 →"}
                  </Link>
                </div>
              </>
            )}
          </section>
        </div>

        <section className="bg-card rounded-xl border border-slate-200 p-5">
          <h2 className="font-semibold text-slate-900">每道题正确率</h2>
          {results.questionAccuracy.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                compact
                description="添加并发布题目后，将按批改结果统计每道题的得分与正确率。"
                icon={ClipboardList}
                title="该任务暂无题目"
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200/85">
              <table className="tt-sticky-table w-full min-w-[680px] text-left text-sm">
                <thead className="text-muted-foreground border-b bg-slate-50/80">
                  <tr>
                    <th className="px-4 py-3 font-medium">题目</th>
                    <th className="px-3 py-3 font-medium">分值</th>
                    <th className="px-3 py-3 font-medium">已判定</th>
                    <th className="px-3 py-3 font-medium">正确人数</th>
                    <th className="px-4 py-3 font-medium">正确率</th>
                  </tr>
                </thead>
                <tbody>
                  {results.questionAccuracy.map((question) => (
                    <tr
                      className="border-b last:border-0"
                      key={question.assignmentQuestionId}
                    >
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {question.sortOrder}. {question.title}
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        {question.points}
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        {question.judgedCount}
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        {question.correctCount}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {accuracyText(question.accuracy)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="bg-card rounded-xl border border-slate-200 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="font-semibold text-slate-900">学生成绩列表</h2>
            <p className="text-muted-foreground text-xs">
              待人工批改提交不进入平均分和成绩分布
            </p>
          </div>
          {results.students.items.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                compact
                description="有在班学生提交并批改后，成绩记录会显示在此处。"
                icon={Users}
                title="暂无学生成绩数据"
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200/85">
              <table className="tt-sticky-table w-full min-w-[820px] text-left text-sm">
                <thead className="text-muted-foreground border-b bg-slate-50/80">
                  <tr>
                    <th className="px-4 py-3 font-medium">学生</th>
                    <th className="px-3 py-3 font-medium">学号</th>
                    <th className="px-3 py-3 font-medium">提交状态</th>
                    <th className="px-3 py-3 font-medium">成绩</th>
                    <th className="px-3 py-3 font-medium">提交时间</th>
                    <th className="px-4 py-3 font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {results.students.items.map((student) => {
                    const finalized =
                      student.status === SubmissionStatus.GRADED ||
                      student.status === SubmissionStatus.PUBLISHED;
                    return (
                      <tr
                        className="border-b last:border-0"
                        key={student.studentId}
                        id={`student-${student.studentId}`}
                      >
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">
                            {student.displayName}
                          </p>
                          <p className="text-muted-foreground">
                            {student.email}
                          </p>
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          {student.studentNo ?? "—"}
                        </td>
                        <td className="px-3 py-3">
                          {student.status
                            ? assignmentResultStatusLabels[student.status]
                            : "未提交"}
                          {student.attemptNumber
                            ? ` · 第 ${student.attemptNumber} 次`
                            : ""}
                        </td>
                        <td className="px-3 py-3 font-medium tabular-nums">
                          {finalized &&
                          student.score !== null &&
                          student.maxScore !== null ? (
                            <span>
                              {scoreText(student.score, student.maxScore)}
                              <span className="mt-1 block text-xs font-normal text-slate-500">
                                原始：{student.score} / {student.maxScore}
                              </span>
                            </span>
                          ) : student.status ? (
                            "待批改"
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-3 tabular-nums">
                          {student.submittedAt?.toLocaleString("zh-CN") ?? "—"}
                        </td>
                        <td className="px-4 py-3">
                          {student.submissionId ? (
                            <Link
                              prefetch={false}
                              aria-label={`查看 ${student.displayName} 的作答`}
                              className="tt-btn-line"
                              href={studentDetailHref(
                                results.assignment.id,
                                student.studentId,
                                student.submissionId,
                                results.students.page,
                                results.students.pageSize,
                                examSessionId,
                                listContext,
                              )}
                              title="查看作答"
                            >
                              <Eye aria-hidden="true" className="size-4" />
                              查看作答
                            </Link>
                          ) : (
                            <span className="text-sm text-slate-400">
                              未提交，暂无作答
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <ResultsPagination
            originParams={keepOriginParams(new URLSearchParams()).toString()}
            examId={examSessionId}
            listContext={listContext}
            assignmentId={results.assignment.id}
            page={results.students.page}
            pageSize={results.students.pageSize}
            total={results.students.total}
            totalPages={results.students.totalPages}
          />
        </section>
      </section>
    );
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
