import Link from "next/link";
import {
  BarChart3,
  CalendarClock,
  ClipboardCheck,
  FileText,
  ShieldCheck,
  Users,
} from "lucide-react";
import { AssessmentWorkspaceHeader } from "@/components/assignments/assessment-workspace-header";
import {
  formatAssessmentDateTime,
  resolveExamSessionStatus,
} from "@/components/assignments/assessment-header-model";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { ExamTypeBadge } from "@/components/exams/exam-type-badge";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  examClassroomHref,
  examMonitorHref,
  examWorkspaceHref,
} from "@/services/exams/classroom-navigation";
import type { getTeacherExamDetails } from "@/services/exams/analysis";

type ExamDetails = Awaited<ReturnType<typeof getTeacherExamDetails>>;

const display = (value: number | null, suffix = "") =>
  value === null ? "—" : `${value.toFixed(1)}${suffix}`;

export function ExamWorkspaceSummary({
  details,
  listContext,
  backHref = "/teacher/exams",
}: {
  details: ExamDetails;
  listContext?: string;
  backHref?: string;
}) {
  const { exam, analysis, classroomProgress } = details;
  const now = new Date();
  const statusInfo = resolveExamSessionStatus(exam, now);
  return (
    <div className="space-y-5">
      <AssessmentWorkspaceHeader
        kind="exam"
        title={exam.title}
        badges={
          <>
            <ExamTypeBadge type={exam.type} />
            <StatusBadge tone={statusInfo.tone}>{statusInfo.label}</StatusBadge>
          </>
        }
        meta={[
          <span key="classes" className="inline-flex items-center gap-1.5">
            <Users aria-hidden="true" className="size-3.5 text-slate-400" />
            {exam.assignments.length} 个教学班
          </span>,
          <span
            key="window"
            className="inline-flex items-center gap-1.5 tabular-nums"
          >
            <CalendarClock
              aria-hidden="true"
              className="size-3.5 text-slate-400"
            />
            {formatAssessmentDateTime(exam.startsAt)} 至{" "}
            {formatAssessmentDateTime(exam.endsAt)}
          </span>,
          <span key="rules" className="inline-flex items-center gap-1.5">
            <ShieldCheck
              aria-hidden="true"
              className="size-3.5 text-slate-400"
            />
            切屏 ≤ {exam.allowedSwitches} 次 · 可考 {exam.allowedAttempts} 次 ·{" "}
            {exam.autoSubmitOnExit ? "退出自动交卷" : "退出可继续作答"}
          </span>,
        ]}
        actions={
          <TeacherBackLink href={backHref}>返回考试管理</TeacherBackLink>
        }
      />
      <section
        className="bg-card rounded-xl border border-slate-200 p-5"
        aria-labelledby="exam-classrooms"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="exam-classrooms"
            className="text-base font-semibold text-slate-900"
          >
            教学班
          </h2>
          {!!exam.assignments.length && !exam.cancelledAt && (
            <p className="text-xs leading-5 text-slate-500">
              实考按已交卷统计，含自动收卷。同一学生按最新有效答卷计一次。
            </p>
          )}
        </div>
        {exam.assignments.length ? (
          <ul className="mt-4 space-y-2.5">
            {exam.assignments.map((assignment) => {
              const base = examClassroomHref(exam.id, assignment.id);
              const progress = classroomProgress[assignment.id];
              const destinations = [
                { label: "查看试卷", href: base, icon: FileText },
                {
                  label: "答卷与批改",
                  href: `${base}/submissions`,
                  icon: ClipboardCheck,
                },
                {
                  label: "成绩统计",
                  href: `${base}/results`,
                  icon: BarChart3,
                },
                {
                  label: "监考与公布",
                  href: examMonitorHref(exam.id, assignment.classroomId),
                  icon: ShieldCheck,
                },
              ];
              return (
                <li
                  key={assignment.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200/85 bg-slate-50/75 px-4 py-3.5 transition-colors hover:border-sky-200 hover:bg-sky-50/30"
                >
                  <div className="min-w-0">
                    <h3 className="font-semibold [overflow-wrap:anywhere] text-slate-900">
                      {assignment.classroom.name}
                    </h3>
                    {!exam.cancelledAt && (
                      <dl className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                        <div className="flex items-baseline gap-1.5">
                          <dt className="text-slate-500">实考</dt>
                          <dd className="font-semibold text-slate-900 tabular-nums">
                            {progress.participated} 人
                          </dd>
                        </div>
                        <div className="flex items-baseline gap-1.5">
                          <dt className="text-slate-500">待批改</dt>
                          <dd
                            className={`font-semibold tabular-nums ${
                              progress.pending
                                ? "rounded-md bg-amber-100/80 px-1.5 py-0.5 text-amber-800"
                                : "text-slate-900"
                            }`}
                          >
                            {progress.pending} 人
                          </dd>
                        </div>
                        <div className="flex items-baseline gap-1.5">
                          <dt className="text-slate-500">已公布</dt>
                          <dd className="font-semibold text-emerald-700 tabular-nums">
                            {progress.published} 人
                          </dd>
                        </div>
                      </dl>
                    )}
                  </div>
                  <nav
                    className="flex flex-wrap items-center gap-2"
                    aria-label={`${assignment.classroom.name}的考试功能`}
                  >
                    {destinations.map(({ label, href, icon: Icon }) => (
                      <Link
                        prefetch={false}
                        key={label}
                        href={examWorkspaceHref(href, listContext)}
                        className="tt-btn-line shrink-0"
                      >
                        <Icon aria-hidden="true" className="size-3.5" />
                        <span>{label}</span>
                      </Link>
                    ))}
                  </nav>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-500">
            本场考试暂无可查看的教学班。
          </p>
        )}
      </section>
      <div id="exam-analysis" className="scroll-mt-24">
        {exam.cancelledAt ? (
          <div className="bg-card rounded-xl border border-slate-200 p-4 text-sm text-slate-600">
            考试已取消，暂无参考率或题目分析。
          </div>
        ) : exam.endsAt > now ? (
          <div className="bg-card rounded-xl border border-slate-200 p-4 text-sm text-slate-600">
            考试结束且公布成绩后，可查看参考率和题目分析。
          </div>
        ) : !analysis ? (
          <div className="bg-card rounded-xl border border-slate-200 p-4 text-sm text-slate-600">
            尚无教学班公布成绩。公布进度可在对应班级的「监考与公布」中查看。
          </div>
        ) : (
          <div className="space-y-4">
            <section
              className="bg-card rounded-xl border border-slate-200 p-5"
              aria-label="参考率"
            >
              <h2 className="text-base font-semibold text-slate-900">参考率</h2>
              <p className="mt-2 text-2xl font-semibold text-sky-800 tabular-nums">
                {display(analysis.overview.participationRate, "%")}
              </p>
              <p className="mt-1 text-sm text-slate-600 tabular-nums">
                场次汇总 · 应考 {analysis.overview.expected} 人，实考{" "}
                {analysis.overview.participated} 人；已公布成绩的班级{" "}
                {analysis.overview.publishedClassrooms}/
                {analysis.overview.totalClassrooms}。
              </p>
            </section>
            <section className="bg-card rounded-xl border border-slate-200 p-5">
              <h2 className="text-base font-semibold text-slate-900">
                场次题目分析
              </h2>
              {analysis.questions.length ? (
                <div className="mt-4 overflow-x-auto">
                  <table className="tt-sticky-table w-full min-w-[850px] text-left text-sm">
                    <thead className="text-muted-foreground border-b bg-slate-50/80">
                      <tr>
                        <th className="px-4 py-3 font-medium">题目</th>
                        <th className="px-3 py-3 font-medium">题型</th>
                        <th className="px-3 py-3 font-medium">满分</th>
                        <th className="px-3 py-3 font-medium">均分</th>
                        <th className="px-3 py-3 font-medium">难度 P</th>
                        <th className="px-3 py-3 font-medium">区分度 D</th>
                        <th className="px-3 py-3 font-medium">正确率</th>
                        <th className="px-3 py-3 font-medium">平均用时</th>
                        <th className="px-4 py-3 font-medium">选项分布</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analysis.questions.map((row) => (
                        <tr
                          className="border-b last:border-0"
                          key={`${row.number}:${row.questionId}`}
                        >
                          <td className="px-4 py-3 font-medium text-slate-900">
                            {row.number}. {row.title}
                          </td>
                          <td className="px-3 py-3">{row.type}</td>
                          <td className="px-3 py-3 tabular-nums">
                            {row.points}
                          </td>
                          <td className="px-3 py-3 tabular-nums">
                            {display(row.averageScore)}
                          </td>
                          <td className="px-3 py-3 tabular-nums">
                            {display(row.difficulty)}
                          </td>
                          <td className="px-3 py-3 tabular-nums">
                            {display(row.discrimination)}
                          </td>
                          <td className="px-3 py-3 tabular-nums">
                            {display(row.accuracy, "%")}
                          </td>
                          <td className="px-3 py-3 tabular-nums">
                            {row.averageTimeMs === null
                              ? "—"
                              : `${display(row.averageTimeMs / 1000)} 秒`}
                          </td>
                          <td className="px-4 py-3">
                            {row.options
                              .map(
                                (option) =>
                                  `${option.label} ${display(option.rate, "%")}`,
                              )
                              .join(" · ") || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-500">
                  暂无可分析的题目。
                </p>
              )}
              <p className="mt-3 text-xs text-slate-500">
                题目指标仅基于已公布的逐题批改；形成性评价数据人工改分不能反推逐题得分。样本不足时区分度显示“—”。
              </p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
